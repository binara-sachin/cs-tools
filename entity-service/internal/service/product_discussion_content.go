// Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
//
// WSO2 LLC. licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

package service

import (
	"container/list"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/wso2-open-operations/cs-tools/entity-service/internal/apierror"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/domain"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/engineeringentity"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/repository"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/validate"
)

const (
	// DefaultProductDiscussionContentCacheTTL is GIT_INTERNALS_CONTENT_CACHE_TTL's default.
	DefaultProductDiscussionContentCacheTTL = 15 * time.Minute

	contentCommentsWanted  = 100
	contentCacheCapacity   = 500
	contentUpstreamTimeout = 20 * time.Second // under the 60 s request timeout
	// contentRateLimitWarnBelow is the GitHub rate limit remainder under which a read logs a WARN.
	contentRateLimitWarnBelow = 500

	msgGitHubContentUnavailable = "The discussion content could not be loaded from GitHub."
	msgGitHubContentRateLimited = "GitHub is rate limiting requests; try again later."
	msgGitHubIssueGone          = "The GitHub issue no longer exists."
	msgContentLinkNotActive     = "The GitHub issue is not linked to this product discussion (link state %s); its content cannot be read."
)

// ProductDiscussionContentService reads a product discussion's issue body and
// conversation live from GitHub. CSM stores none of it: a small in-memory cache per
// process keeps the last reads.
type ProductDiscussionContentService interface {
	Content(ctx context.Context, id string) (domain.ProductDiscussionContent, error)
	// ContainsAssetURL implements discussionContentSource for the asset proxy: it is
	// true when the URL occurs in the issue body or any conversation comment, as
	// GitHub holds them (before the portal's attribution line is removed). A stale
	// copy is accepted; no caller check (the asset service makes it).
	ContainsAssetURL(ctx context.Context, workItemID, url string) (bool, error)
}

type productDiscussionContentEngineering interface {
	GetIssueContent(ctx context.Context, org, owner, repo string, number, comments int) (engineeringentity.IssueContent, error)
}

// contentEntry is one cached read. It keeps what GitHub answered (the asset check
// needs the bodies as they are) and which comments were the portal's.
type contentEntry struct {
	id  string
	raw engineeringentity.IssueContent
	// portal maps a GitHub comment id to the delivered portal command that posted it.
	portal map[int64]repository.PortalCommentRef
	// fetchedOn is when the upstream call began, so a change that landed while it
	// was running still invalidates the entry.
	fetchedOn time.Time
}

// contentFlight is the one upstream call in progress for a work item.
type contentFlight struct {
	startedOn time.Time
	done      chan struct{}
	entry     *contentEntry
	err       error
}

// contentDBError marks a database failure inside a read, which is not GitHub's.
type contentDBError struct{ err error }

func (e *contentDBError) Error() string { return e.err.Error() }
func (e *contentDBError) Unwrap() error { return e.err }

type productDiscussionContentService struct {
	eng    productDiscussionContentEngineering
	repo   repository.ProductDiscussionContentRepository
	access AccessService
	ttl    time.Duration // 0: no cache
	now    func() time.Time
	cap    int

	mu      sync.Mutex
	lru     *list.List // of *contentEntry, most recently used first
	items   map[string]*list.Element
	flights map[string]*contentFlight
}

// NewProductDiscussionContentService constructs the service. ttl is how long a cached
// read is served; 0 turns the cache off.
func NewProductDiscussionContentService(eng productDiscussionContentEngineering, repo repository.ProductDiscussionContentRepository, access AccessService, ttl time.Duration) ProductDiscussionContentService {
	return newProductDiscussionContentService(eng, repo, access, ttl, time.Now, contentCacheCapacity)
}

func newProductDiscussionContentService(eng productDiscussionContentEngineering, repo repository.ProductDiscussionContentRepository, access AccessService, ttl time.Duration, now func() time.Time, capacity int) *productDiscussionContentService {
	if ttl < 0 {
		ttl = 0
	}
	return &productDiscussionContentService{
		eng: eng, repo: repo, access: access, ttl: ttl, now: now, cap: capacity,
		lru: list.New(), items: map[string]*list.Element{}, flights: map[string]*contentFlight{},
	}
}

func (s *productDiscussionContentService) Content(ctx context.Context, id string) (domain.ProductDiscussionContent, error) {
	if err := RequireInternalCaller(ctx, s.access, productWorkItemForbidden); err != nil {
		return domain.ProductDiscussionContent{}, err
	}
	if !validate.IsUUID(id) {
		return domain.ProductDiscussionContent{}, &apierror.ValidationError{Msg: fmt.Sprintf("id contains invalid UUID: %q", id)}
	}
	link, err := s.repo.ContentLink(ctx, id)
	if err != nil {
		return domain.ProductDiscussionContent{}, err
	}
	if link.LinkState != "ACTIVE" {
		return domain.ProductDiscussionContent{}, &apierror.ConflictError{
			Msg: fmt.Sprintf(msgContentLinkNotActive, link.LinkState), Code: apierror.CodeLinkNotActive}
	}
	e, stale, err := s.load(ctx, link)
	if err != nil {
		return domain.ProductDiscussionContent{}, err
	}
	return buildProductDiscussionContent(e, stale), nil
}

func (s *productDiscussionContentService) ContainsAssetURL(ctx context.Context, workItemID, url string) (bool, error) {
	link, err := s.repo.ContentLink(ctx, workItemID)
	if err != nil {
		return false, err
	}
	if link.LinkState != "ACTIVE" {
		return false, nil
	}
	e, _, err := s.load(ctx, link)
	if err != nil {
		return false, err
	}
	if e.raw.Body != nil && strings.Contains(*e.raw.Body, url) {
		return true, nil
	}
	for _, c := range e.raw.Comments {
		if strings.Contains(c.Body, url) {
			return true, nil
		}
	}
	return false, nil
}

// load returns the content entry for the link: from the cache while it is fresh,
// otherwise from GitHub. stale is true when GitHub failed and an older entry is served.
func (s *productDiscussionContentService) load(ctx context.Context, link repository.ProductDiscussionContentLink) (e *contentEntry, stale bool, err error) {
	id := link.WorkItemID
	if s.ttl > 0 {
		s.mu.Lock()
		hit := s.freshLocked(id, link)
		s.mu.Unlock()
		if hit != nil {
			slog.DebugContext(ctx, "product discussion content: cache hit", "workItemId", id)
			return hit, false, nil
		}
	}
	e, err = s.fetch(ctx, link)
	if err == nil {
		return e, false, nil
	}
	if cerr := ctx.Err(); cerr != nil {
		return nil, false, cerr // the caller gave up: nothing to cache, nothing to fall back on
	}
	var dbErr *contentDBError
	if errors.As(err, &dbErr) {
		return nil, false, dbErr.err
	}
	var ee *engineeringentity.Error
	if errors.As(err, &ee) && ee.StatusCode == http.StatusNotFound {
		s.drop(id)
		slog.InfoContext(ctx, "product discussion content: issue not found on GitHub", "workItemId", id)
		return nil, false, &apierror.NotFoundError{Msg: msgGitHubIssueGone, Code: apierror.CodeGitHubIssueNotFound}
	}
	if s.ttl > 0 {
		s.mu.Lock()
		old := s.peekLocked(id)
		s.mu.Unlock()
		if old != nil {
			slog.WarnContext(ctx, "product discussion content: GitHub read failed, serving the earlier copy", "workItemId", id, "cache", "stale", "err", err)
			return old, true, nil
		}
	}
	slog.WarnContext(ctx, "product discussion content: GitHub read failed", "workItemId", id, "err", err)
	out := &UpstreamFailureError{Status: http.StatusServiceUnavailable, Msg: msgGitHubContentUnavailable, Code: apierror.CodeGitHubUnavailable}
	if ee != nil && ee.RetryAfter > 0 {
		out.RetryAfter = ee.RetryAfter
		if ee.StatusCode == http.StatusTooManyRequests {
			out.Msg = msgGitHubContentRateLimited
		}
	}
	return nil, false, out
}

// fetch makes the upstream call, one at a time per work item: callers that arrive
// while one is running wait for its answer. The call outlives the caller that began
// it, so that caller going away does not fail the others.
func (s *productDiscussionContentService) fetch(ctx context.Context, link repository.ProductDiscussionContentLink) (*contentEntry, error) {
	id := link.WorkItemID
	if s.ttl <= 0 {
		return s.upstream(ctx, link, s.now())
	}
	s.mu.Lock()
	if f, ok := s.flights[id]; ok {
		if link.ContentChangedOn == nil || f.startedOn.After(*link.ContentChangedOn) {
			s.mu.Unlock()
			return s.wait(ctx, f)
		}
		// The call in progress began before the last change: it cannot answer this
		// request, so this one reads for itself.
		s.mu.Unlock()
		e, err := s.upstream(ctx, link, s.now())
		if err == nil {
			s.store(e)
		}
		return e, err
	}
	// A call that just finished may have stored a fresh entry.
	if hit := s.freshLocked(id, link); hit != nil {
		s.mu.Unlock()
		return hit, nil
	}
	f := &contentFlight{startedOn: s.now(), done: make(chan struct{})}
	s.flights[id] = f
	s.mu.Unlock()

	bg := context.WithoutCancel(ctx)
	go func() {
		e, err := s.upstream(bg, link, f.startedOn)
		s.mu.Lock()
		if err == nil {
			s.storeLocked(e)
		}
		if s.flights[id] == f {
			delete(s.flights, id)
		}
		f.entry, f.err = e, err
		s.mu.Unlock()
		close(f.done)
	}()
	return s.wait(ctx, f)
}

func (s *productDiscussionContentService) wait(ctx context.Context, f *contentFlight) (*contentEntry, error) {
	select {
	case <-f.done:
		return f.entry, f.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// upstream reads the issue from GitHub and which comments are the portal's.
func (s *productDiscussionContentService) upstream(ctx context.Context, link repository.ProductDiscussionContentLink, startedOn time.Time) (*contentEntry, error) {
	ctx, cancel := context.WithTimeout(ctx, contentUpstreamTimeout)
	defer cancel()
	began := time.Now()
	raw, err := s.eng.GetIssueContent(ctx, link.Owner, link.Owner, link.Repository, link.IssueNumber, contentCommentsWanted)
	elapsed := time.Since(began)
	if err != nil {
		slog.DebugContext(ctx, "product discussion content: upstream failed", "workItemId", link.WorkItemID, "durationMs", elapsed.Milliseconds())
		return nil, err
	}
	attrs := []any{"workItemId", link.WorkItemID, "cache", "miss", "durationMs", elapsed.Milliseconds()}
	if rl := raw.RateLimit; rl != nil {
		attrs = append(attrs, "rateLimitRemaining", rl.Remaining)
		if rl.Remaining < contentRateLimitWarnBelow {
			slog.WarnContext(ctx, "product discussion content: GitHub rate limit is low", attrs...)
		} else {
			slog.InfoContext(ctx, "product discussion content: read from GitHub", attrs...)
		}
	} else {
		slog.InfoContext(ctx, "product discussion content: read from GitHub", attrs...)
	}
	// Read after the upstream call: a portal comment delivered meanwhile is then
	// known as the portal's (its delivery also moves content_changed_on).
	refs, err := s.repo.PortalComments(ctx, link.WorkItemID)
	if err != nil {
		return nil, &contentDBError{err: err}
	}
	portal := make(map[int64]repository.PortalCommentRef, len(refs))
	for _, r := range refs {
		portal[r.GitHubCommentID] = r
	}
	return &contentEntry{id: link.WorkItemID, raw: raw, portal: portal, fetchedOn: startedOn}, nil
}

// freshLocked is the cached entry when it may still be served: younger than the TTL
// and read after the link's last content change.
func (s *productDiscussionContentService) freshLocked(id string, link repository.ProductDiscussionContentLink) *contentEntry {
	e := s.peekLocked(id)
	if e == nil {
		return nil
	}
	if s.now().Sub(e.fetchedOn) >= s.ttl {
		return nil
	}
	if link.ContentChangedOn != nil && !e.fetchedOn.After(*link.ContentChangedOn) {
		return nil
	}
	return e
}

// peekLocked returns the entry whatever its age, and marks it recently used.
func (s *productDiscussionContentService) peekLocked(id string) *contentEntry {
	el, ok := s.items[id]
	if !ok {
		return nil
	}
	s.lru.MoveToFront(el)
	return el.Value.(*contentEntry)
}

func (s *productDiscussionContentService) store(e *contentEntry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.storeLocked(e)
}

func (s *productDiscussionContentService) storeLocked(e *contentEntry) {
	if s.ttl <= 0 || s.cap <= 0 {
		return
	}
	if el, ok := s.items[e.id]; ok {
		// Never replace an entry with an older read.
		if old := el.Value.(*contentEntry); old.fetchedOn.After(e.fetchedOn) {
			s.lru.MoveToFront(el)
			return
		}
		el.Value = e
		s.lru.MoveToFront(el)
		return
	}
	s.items[e.id] = s.lru.PushFront(e)
	for s.lru.Len() > s.cap {
		last := s.lru.Back()
		delete(s.items, last.Value.(*contentEntry).id)
		s.lru.Remove(last)
	}
}

func (s *productDiscussionContentService) drop(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if el, ok := s.items[id]; ok {
		s.lru.Remove(el)
		delete(s.items, id)
	}
}

// buildProductDiscussionContent derives the response from a cached read.
func buildProductDiscussionContent(e *contentEntry, stale bool) domain.ProductDiscussionContent {
	out := domain.ProductDiscussionContent{
		DescriptionEditedOn: e.raw.BodyEditedOn,
		Conversation:        make([]domain.ProductDiscussionContentComment, 0, len(e.raw.Comments)),
		ConversationTotal:   e.raw.CommentsTotal,
		FetchedOn:           e.fetchedOn,
		Stale:               stale,
	}
	if e.raw.Body != nil && strings.TrimSpace(*e.raw.Body) != "" {
		d := *e.raw.Body
		out.Description = &d
		out.IssueInfo = ParseProductDiscussionInfo(d)
	}
	for _, c := range e.raw.Comments {
		item := domain.ProductDiscussionContentComment{
			GitHubCommentID: c.ID, Body: c.Body, CreatedOn: c.CreatedOn, LastEditedOn: c.EditedOn,
			Origin: domain.ProductDiscussionOriginGitHub, AuthorLogin: c.AuthorLogin,
		}
		if ref, ok := e.portal[c.ID]; ok {
			author, cmd := ref.RequestedBy, ref.CommandID
			item.Origin = domain.ProductDiscussionOriginPortal
			item.Body = stripPortalAttribution(c.Body)
			item.Author, item.CommandID = &author, &cmd
		}
		out.Conversation = append(out.Conversation, item)
	}
	out.ConversationTruncated = e.raw.CommentsTotal > len(e.raw.Comments)
	return out
}
