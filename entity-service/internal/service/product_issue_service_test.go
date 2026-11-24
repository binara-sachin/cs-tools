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
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/wso2-open-operations/cs-tools/entity-service/internal/apierror"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/domain"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/engineeringentity"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/repository"
)

const (
	piItem1 = "0190a4b0-0000-7000-8000-0000000000b1"
	piItem2 = "0190a4b0-0000-7000-8000-0000000000b2"
)

type fakePIRepo struct {
	kase    repository.ProductWorkItemCase
	loadErr error

	byIssue    []string // successive FindByGitHubIssue answers; the last repeats
	findCalls  int
	mappedOK   bool
	mappedErr  error
	mappedArgs [][2]string

	beingCreated    bool
	beingCreatedErr error

	linkCreated bool
	linkErr     error
	activeLink  string                             // ActiveLinkID's answer: "" = no active link to the case
	target      *repository.ProductIssueLinkTarget // LinkTarget's answer; nil = open, ACTIVE, no labels
	targetErr   error
	linkCalls   []string // "workItemID->caseID"
	registerErr error
	registered  []repository.ManualRegisterParams
	registerID  string
	detail      domain.ProductIssueDetail
	unlinkOK    bool
	unlinkErr   error
	unlinkArgs  []string
}

func (f *fakePIRepo) LoadCase(context.Context, string) (repository.ProductWorkItemCase, error) {
	return f.kase, f.loadErr
}
func (f *fakePIRepo) ListForCase(context.Context, string) ([]domain.ProductIssueSummary, error) {
	return []domain.ProductIssueSummary{{ID: piItem1}}, nil
}
func (f *fakePIRepo) GetSummary(_ context.Context, id string) (domain.ProductIssueSummary, error) {
	return domain.ProductIssueSummary{ID: id, Number: "PI0000001"}, nil
}
func (f *fakePIRepo) GetDetail(context.Context, string) (domain.ProductIssueDetail, error) {
	return f.detail, nil
}
func (f *fakePIRepo) Search(context.Context, domain.SearchProductIssuesFilters, domain.Pagination) ([]domain.ProductIssueSummary, int, error) {
	return nil, 0, nil
}
func (f *fakePIRepo) FindByGitHubIssue(context.Context, string, string, int) (string, error) {
	i := f.findCalls
	f.findCalls++
	if len(f.byIssue) == 0 {
		return "", nil
	}
	if i >= len(f.byIssue) {
		i = len(f.byIssue) - 1
	}
	return f.byIssue[i], nil
}
func (f *fakePIRepo) MappedRepository(_ context.Context, o, r string) (string, string, bool, error) {
	f.mappedArgs = append(f.mappedArgs, [2]string{o, r})
	return "example-org", "is", f.mappedOK, f.mappedErr
}
func (f *fakePIRepo) IssueBeingCreated(context.Context, string, string, int) (bool, error) {
	return f.beingCreated, f.beingCreatedErr
}
func (f *fakePIRepo) LinkExisting(_ context.Context, wi, caseID, _ string) (string, bool, error) {
	f.linkCalls = append(f.linkCalls, wi+"->"+caseID)
	return "link-1", f.linkCreated, f.linkErr
}
func (f *fakePIRepo) ActiveLinkID(context.Context, string, string) (string, error) {
	return f.activeLink, nil
}
func (f *fakePIRepo) LinkTarget(_ context.Context, wi string) (repository.ProductIssueLinkTarget, error) {
	if f.targetErr != nil {
		return repository.ProductIssueLinkTarget{}, f.targetErr
	}
	if f.target != nil {
		return *f.target, nil
	}
	return repository.ProductIssueLinkTarget{WorkItemID: wi, Number: "PI0000001", Owner: "example-org", Repository: "is",
		IssueNumber: 42, LinkState: "ACTIVE", Labels: []string{}}, nil
}
func (f *fakePIRepo) RegisterManualProductIssue(_ context.Context, p repository.ManualRegisterParams) (string, error) {
	f.registered = append(f.registered, p)
	return f.registerID, f.registerErr
}
func (f *fakePIRepo) Unlink(_ context.Context, caseID, wi, actor string) (bool, error) {
	f.unlinkArgs = []string{caseID, wi, actor}
	return f.unlinkOK, f.unlinkErr
}

type piEnv struct {
	svc  ProductIssueService
	eng  *fakePWEng
	repo *fakePIRepo
}

func newPIEnv() *piEnv {
	body := "Details.\n\nProduct : is-6.1.0\nPublic Git Issue : https://github.com/o/r/issues/1\nABT Team : Sirius\nOpened by : opener@wso2.com"
	eng := &fakePWEng{detail: engineeringentity.IssueDetail{
		NodeID: "I_n1", Number: 42, Title: " Broken thing ", Body: &body, State: "open",
		Labels: []string{"Origin/CS", "Type/Incident", "Priority/High(P2)"}, HTMLURL: "https://github.com/example-org/is/issues/42",
		CreatedAt: "2026-11-01T10:00:00Z", UpdatedAt: "2026-11-02T10:00:00Z",
	}}
	repo := &fakePIRepo{
		kase:     repository.ProductWorkItemCase{ID: pwCaseID, Number: "CS1", State: domain.CaseStateOpen},
		mappedOK: true, registerID: piItem1,
	}
	return &piEnv{svc: NewProductIssueService(eng, repo, internalAccess{}), eng: eng, repo: repo}
}

func (e *piEnv) link(req domain.LinkProductIssueRequest) (domain.ProductIssueSummary, bool, error) {
	req.CaseID = pwCaseID
	return e.svc.Link(pwCtx(), req)
}

func byIssue() domain.LinkProductIssueRequest {
	return domain.LinkProductIssueRequest{Owner: "WSO2-Enterprise", Repository: "IS", IssueNumber: 42}
}

func TestProductIssueLink_ByWorkItemID(t *testing.T) {
	t.Run("new link is created", func(t *testing.T) {
		e := newPIEnv()
		e.repo.linkCreated = true
		sum, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		if err != nil || !created || sum.ID != piItem1 {
			t.Fatalf("created=%v err=%v sum=%+v", created, err, sum)
		}
		if len(e.repo.linkCalls) != 1 || e.repo.linkCalls[0] != piItem1+"->"+pwCaseID || e.eng.detailCalls != 0 {
			t.Errorf("link calls %v, github calls %d", e.repo.linkCalls, e.eng.detailCalls)
		}
	})
	t.Run("already linked to this case is idempotent", func(t *testing.T) {
		e := newPIEnv()
		e.repo.activeLink = "link-0"
		// LinkExisting still runs (a concurrent unlink could have removed the link);
		// it reports created=false, so nothing is written.
		_, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		if err != nil || created || len(e.repo.linkCalls) != 1 {
			t.Fatalf("created=%v err=%v calls=%v", created, err, e.repo.linkCalls)
		}
	})
	t.Run("an already-linked case re-linking a resolved issue stays a no-op", func(t *testing.T) {
		e := newPIEnv()
		e.repo.activeLink = "link-0"
		e.repo.target = &repository.ProductIssueLinkTarget{ResolvedOrClosed: true, LinkState: "ACTIVE"}
		_, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		if err != nil || created {
			t.Fatalf("created=%v err=%v", created, err)
		}
	})
	t.Run("an issue linked to another case links to this one too", func(t *testing.T) {
		e := newPIEnv()
		e.repo.linkCreated = true // the repository inserts: other cases' links do not matter
		_, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		if err != nil || !created || len(e.repo.linkCalls) != 1 {
			t.Fatalf("created=%v err=%v calls=%v", created, err, e.repo.linkCalls)
		}
	})
	t.Run("a resolved issue is a 409 issue_resolved", func(t *testing.T) {
		e := newPIEnv()
		e.repo.target = &repository.ProductIssueLinkTarget{ResolvedOrClosed: true, LinkState: "ACTIVE"}
		_, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		var ce *apierror.ConflictError
		if !errors.As(err, &ce) || ce.Code != apierror.CodeIssueResolved || len(e.repo.linkCalls) != 0 {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("an inactive GitHub link is a 409 link_inactive", func(t *testing.T) {
		e := newPIEnv()
		e.repo.target = &repository.ProductIssueLinkTarget{LinkState: "DELETED"}
		_, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		var ce *apierror.ConflictError
		if !errors.As(err, &ce) || ce.Code != apierror.CodeLinkInactive {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("a patch issue is refused", func(t *testing.T) {
		e := newPIEnv()
		e.repo.target = &repository.ProductIssueLinkTarget{LinkState: "ACTIVE", Labels: []string{"Type/Patch"}}
		_, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		var ve *apierror.ValidationError
		if !errors.As(err, &ve) {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("not a product issue is a 404", func(t *testing.T) {
		e := newPIEnv()
		e.repo.targetErr = &apierror.NotFoundError{Msg: "product issue not found"}
		_, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1})
		var nfe *apierror.NotFoundError
		if !errors.As(err, &nfe) {
			t.Fatalf("err = %v", err)
		}
	})
}

func TestProductIssueLink_ByIssue_KnownIssue(t *testing.T) {
	e := newPIEnv()
	e.repo.byIssue = []string{piItem2}
	e.repo.linkCreated = true
	sum, created, err := e.link(byIssue())
	if err != nil || !created || sum.ID != piItem2 {
		t.Fatalf("created=%v err=%v sum=%+v", created, err, sum)
	}
	if e.eng.detailCalls != 0 || len(e.repo.registered) != 0 || e.repo.linkCalls[0] != piItem2+"->"+pwCaseID {
		t.Errorf("known issue must not call GitHub or register: github=%d registered=%d links=%v", e.eng.detailCalls, len(e.repo.registered), e.repo.linkCalls)
	}
}

func TestProductIssueLink_RegistersFromGitHub(t *testing.T) {
	e := newPIEnv()
	sum, created, err := e.link(byIssue())
	if err != nil || !created || sum.ID != piItem1 {
		t.Fatalf("created=%v err=%v sum=%+v", created, err, sum)
	}
	if len(e.repo.registered) != 1 || len(e.repo.linkCalls) != 0 {
		t.Fatalf("registered=%d linkCalls=%v", len(e.repo.registered), e.repo.linkCalls)
	}
	p := e.repo.registered[0]
	if p.Issue.Owner != "example-org" || p.Issue.Repository != "is" || p.Issue.Number != 42 || p.Issue.NodeID != "I_n1" {
		t.Errorf("issue = %+v (the mapping's spelling is used)", p.Issue)
	}
	if p.CaseID != pwCaseID || p.Actor != pwEmail || p.Title != "Broken thing" || p.Priority != "P2" || p.Category != "Type/Incident" ||
		p.OpenedByEmail != "opener@wso2.com" || p.ABTTeam != "Sirius" || p.PublicIssueURL != "https://github.com/o/r/issues/1" {
		t.Errorf("params = %+v", p)
	}
	if p.Description == nil || *p.Description != *e.eng.detail.Body {
		t.Errorf("description = %v, want the issue body as read", p.Description)
	}
	if p.State != "OPEN" || p.GitHubCreatedOn == nil || p.GitHubUpdatedOn == nil || p.GitHubClosedOn != nil {
		t.Errorf("state/timestamps = %s %v %v %v", p.State, p.GitHubCreatedOn, p.GitHubUpdatedOn, p.GitHubClosedOn)
	}
	if len(e.repo.mappedArgs) != 1 || e.repo.mappedArgs[0] != [2]string{"WSO2-Enterprise", "IS"} {
		t.Errorf("mapping lookup = %v", e.repo.mappedArgs)
	}
}

func TestProductIssueLink_RegisterRefusals(t *testing.T) {
	wantStatus400 := func(t *testing.T, err error, contains string) {
		t.Helper()
		var ve *apierror.ValidationError
		if !errors.As(err, &ve) || !strings.Contains(ve.Msg, contains) {
			t.Fatalf("err = %v, want a 400 containing %q", err, contains)
		}
	}
	t.Run("Type/Patch", func(t *testing.T) {
		e := newPIEnv()
		e.eng.detail.Labels = []string{"Origin/CS", "Type/Patch"}
		_, _, err := e.link(byIssue())
		wantStatus400(t, err, "Patch")
		if len(e.repo.registered) != 0 {
			t.Error("registered a patch")
		}
	})
	t.Run("legacy patch label", func(t *testing.T) {
		e := newPIEnv()
		e.eng.detail.Labels = []string{"patch"}
		_, _, err := e.link(byIssue())
		wantStatus400(t, err, "Patch")
	})
	t.Run("pull request", func(t *testing.T) {
		e := newPIEnv()
		e.eng.detail.HTMLURL = "https://github.com/example-org/is/pull/42"
		_, _, err := e.link(byIssue())
		wantStatus400(t, err, "pull request")
	})
	t.Run("unmapped repository", func(t *testing.T) {
		e := newPIEnv()
		e.repo.mappedOK = false
		_, _, err := e.link(byIssue())
		wantStatus400(t, err, "This repository is not mapped to a product.")
		if e.eng.detailCalls != 0 {
			t.Error("called GitHub for an unmapped repository")
		}
	})
	t.Run("GitHub 404", func(t *testing.T) {
		e := newPIEnv()
		e.eng.detailErr = &engineeringentity.Error{StatusCode: http.StatusNotFound, Message: "x"}
		_, _, err := e.link(byIssue())
		var nfe *apierror.NotFoundError
		if !errors.As(err, &nfe) || nfe.Msg != "GitHub issue not found." {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("GitHub 5xx is a generic 502", func(t *testing.T) {
		e := newPIEnv()
		e.eng.detailErr = &engineeringentity.Error{StatusCode: 500, Message: "secret detail"}
		_, _, err := e.link(byIssue())
		var ufe *UpstreamFailureError
		if !errors.As(err, &ufe) || ufe.Status != http.StatusBadGateway || strings.Contains(ufe.Msg, "secret") {
			t.Fatalf("err = %v", err)
		}
	})
	t.Run("GitHub rate limit is a 503", func(t *testing.T) {
		e := newPIEnv()
		e.eng.detailErr = &engineeringentity.Error{StatusCode: http.StatusTooManyRequests}
		_, _, err := e.link(byIssue())
		var ufe *UpstreamFailureError
		if !errors.As(err, &ufe) || ufe.Status != http.StatusServiceUnavailable {
			t.Fatalf("err = %v", err)
		}
	})
}

// A closed GitHub issue is not registered: a newly registered issue has no board
// status, so GitHub's state is its effective state and it is resolved.
func TestProductIssueLink_ClosedIssueIsRefused(t *testing.T) {
	e := newPIEnv()
	reason, closed := "completed", "2026-11-03T10:00:00Z"
	e.eng.detail.State, e.eng.detail.StateReason, e.eng.detail.ClosedAt = "closed", &reason, &closed
	_, _, err := e.link(byIssue())
	var ce *apierror.ConflictError
	if !errors.As(err, &ce) || ce.Code != apierror.CodeIssueResolved || len(e.repo.registered) != 0 {
		t.Fatalf("err = %v registered=%d", err, len(e.repo.registered))
	}
}

// Another request registered the issue between our lookup and our insert: the
// unique index refuses, and the link is made to the row that won, not a 500.
func TestProductIssueLink_RaceReReads(t *testing.T) {
	e := newPIEnv()
	e.repo.byIssue = []string{"", piItem2} // first lookup: unknown; the re-read finds the winner
	e.repo.registerErr = repository.ErrGitHubIssueAlreadyLinked
	e.repo.linkCreated = true
	sum, created, err := e.link(byIssue())
	if err != nil || !created || sum.ID != piItem2 {
		t.Fatalf("created=%v err=%v sum=%+v", created, err, sum)
	}
	if len(e.repo.linkCalls) != 1 || e.repo.linkCalls[0] != piItem2+"->"+pwCaseID {
		t.Errorf("link calls = %v", e.repo.linkCalls)
	}
	// The winner is linked to another case: this case is linked too.
	e = newPIEnv()
	e.repo.byIssue = []string{"", piItem2}
	e.repo.registerErr = repository.ErrGitHubIssueAlreadyLinked
	e.repo.linkCreated = true
	if _, created, err := e.link(byIssue()); err != nil || !created {
		t.Errorf("created=%v err=%v", created, err)
	}
	// Refused but nothing to re-read (node id clash): a 409, never a 500.
	e = newPIEnv()
	e.repo.registerErr = repository.ErrGitHubIssueAlreadyLinked
	_, _, err = e.link(byIssue())
	var ce *apierror.ConflictError
	if !errors.As(err, &ce) {
		t.Errorf("err = %v", err)
	}
}

func TestProductIssueLink_CaseAndBodyValidation(t *testing.T) {
	var ve *apierror.ValidationError
	var nfe *apierror.NotFoundError
	var ce *apierror.ConflictError

	e := newPIEnv()
	e.repo.kase.State = domain.CaseStateClosed
	if _, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); !errors.As(err, &ce) {
		t.Errorf("closed case: %v", err)
	}
	// Every other state may be linked.
	for _, st := range []domain.CaseState{domain.CaseStateAwaitingInfo, domain.CaseStateSolutionProposed, domain.CaseStateWaitingOnWSO2} {
		e = newPIEnv()
		e.repo.kase.State = st
		e.repo.linkCreated = true
		if _, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); err != nil {
			t.Errorf("state %s: %v", st, err)
		}
	}
	e = newPIEnv()
	e.repo.loadErr = &apierror.NotFoundError{Msg: "case not found"}
	if _, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); !errors.As(err, &nfe) {
		t.Errorf("not a case: %v", err)
	}
	for name, req := range map[string]domain.LinkProductIssueRequest{
		"neither":              {},
		"both":                 {WorkItemID: piItem1, Owner: "o", Repository: "r", IssueNumber: 1},
		"partial triple":       {Owner: "o", Repository: "r"},
		"zero issue number":    {Owner: "o", Repository: "r", IssueNumber: 0, WorkItemID: ""},
		"negative issue":       {Owner: "o", Repository: "r", IssueNumber: -3},
		"malformed workItemId": {WorkItemID: "nope"},
	} {
		e = newPIEnv()
		if _, _, err := e.link(req); !errors.As(err, &ve) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestProductIssueUnlink(t *testing.T) {
	e := newPIEnv()
	e.repo.unlinkOK = true
	if err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1); err != nil {
		t.Fatal(err)
	}
	if len(e.repo.unlinkArgs) != 3 || e.repo.unlinkArgs[0] != pwCaseID || e.repo.unlinkArgs[1] != piItem1 || e.repo.unlinkArgs[2] != pwEmail {
		t.Errorf("unlink args = %v", e.repo.unlinkArgs)
	}
	e.repo.unlinkOK = false
	var nfe *apierror.NotFoundError
	if err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1); !errors.As(err, &nfe) {
		t.Errorf("no active link: %v", err)
	}
	// The originating case's link is never removed: 409 originating_link.
	e.repo.unlinkErr = repository.ErrOriginatingCaseLink
	var ce *apierror.ConflictError
	if err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1); !errors.As(err, &ce) || ce.Code != apierror.CodeOriginatingLink {
		t.Errorf("originating link: %v", err)
	}
}

func TestProductIssueReads_CallersAndFilters(t *testing.T) {
	e := newPIEnv()
	custSvc := NewProductIssueService(e.eng, e.repo, customerAccess{})
	var fe *apierror.ForbiddenError
	if _, err := custSvc.ListForCase(pwCtx(), pwCaseID); !errors.As(err, &fe) {
		t.Errorf("customer list: %v", err)
	}
	if _, _, err := custSvc.Link(pwCtx(), domain.LinkProductIssueRequest{CaseID: pwCaseID, WorkItemID: piItem1}); !errors.As(err, &fe) {
		t.Errorf("customer link: %v", err)
	}
	if err := custSvc.Unlink(pwCtx(), pwCaseID, piItem1); !errors.As(err, &fe) {
		t.Errorf("customer unlink: %v", err)
	}

	var ve *apierror.ValidationError
	bad := map[string]domain.SearchProductIssuesFilters{
		"githubState":    {GitHubState: "MERGED"},
		"boardStatus":    {BoardStatuses: []string{"OPEN", "NOPE"}},
		"caseId":         {CaseID: "x"},
		"case+unmatched": {CaseID: pwCaseID, Unmatched: true},
		"long query":     {Query: strings.Repeat("a", 201)},
	}
	for name, f := range bad {
		if _, err := e.svc.Search(pwCtx(), domain.SearchProductIssuesRequest{Filters: f}); !errors.As(err, &ve) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := e.svc.Search(pwCtx(), domain.SearchProductIssuesRequest{Pagination: domain.Pagination{Limit: 51}}); !errors.As(err, &ve) {
		t.Errorf("limit 51: %v", err)
	}
	resp, err := e.svc.Search(pwCtx(), domain.SearchProductIssuesRequest{Filters: domain.SearchProductIssuesFilters{GitHubState: "closed"}})
	if err != nil || resp.Limit != 20 || resp.Offset != 0 {
		t.Errorf("defaults: %+v %v", resp, err)
	}
}

// An issue a case's create request has recorded (PENDING or GITHUB_CREATED) but not
// finished registering must not be registered by a manual link: that would steal it.
func TestProductIssueLink_RefusesAnIssueBeingCreatedFromACase(t *testing.T) {
	e := newPIEnv()
	e.repo.beingCreated = true
	_, _, err := e.link(byIssue())
	var ce *apierror.ConflictError
	if !errors.As(err, &ce) || ce.Code != apierror.CodeRequestInProgress || !strings.Contains(ce.Msg, "retry shortly") {
		t.Fatalf("err = %v, want a 409 request_in_progress", err)
	}
	if len(e.repo.registered) != 0 || e.eng.detailCalls != 0 {
		t.Errorf("registered=%d github reads=%d: nothing may happen", len(e.repo.registered), e.eng.detailCalls)
	}
	// A failed check is an error, not a registration.
	e = newPIEnv()
	e.repo.beingCreatedErr = errors.New("db down")
	if _, _, err := e.link(byIssue()); err == nil || len(e.repo.registered) != 0 {
		t.Fatalf("err = %v registered=%d", err, len(e.repo.registered))
	}
}

func TestProductIssueGet_ParsesTheIssueInfoFromTheDescription(t *testing.T) {
	e := newPIEnv()
	svc := e.svc
	body := "Why.\n\nProduct : is-7.0.0\nUpdate level : undefined\nOpened by : a@wso2.com"
	e.repo.detail = domain.ProductIssueDetail{Description: &body}
	d, err := svc.Get(pwCtx(), piItem1)
	if err != nil {
		t.Fatal(err)
	}
	if d.Description == nil || *d.Description != body {
		t.Errorf("description = %v, want it verbatim", d.Description)
	}
	if d.IssueInfo == nil || d.IssueInfo.Product == nil || *d.IssueInfo.Product != "is-7.0.0" || d.IssueInfo.UpdateLevel != nil ||
		d.IssueInfo.OpenedBy == nil || *d.IssueInfo.OpenedBy != "a@wso2.com" {
		t.Errorf("issueInfo = %+v", d.IssueInfo)
	}
	e.repo.detail = domain.ProductIssueDetail{}
	d, err = svc.Get(pwCtx(), piItem1)
	if err != nil || d.Description != nil || d.IssueInfo != nil {
		t.Errorf("no body: description=%v issueInfo=%v err=%v", d.Description, d.IssueInfo, err)
	}
}

// fakePILinkCommands records the GitHub comments a link queues.
type fakePILinkCommands struct {
	inputs []repository.PortalCommentInput
	err    error
}

func (f *fakePILinkCommands) InsertPortalComment(_ context.Context, in repository.PortalCommentInput) (repository.PortalCommentResult, error) {
	f.inputs = append(f.inputs, in)
	return repository.PortalCommentResult{}, f.err
}
func (f *fakePILinkCommands) UserDisplayName(context.Context, string) (string, error) {
	return "", nil
}

func newPIEffectsEnv() (*piEnv, *fakePWCases, *fakePILinkCommands) {
	e := newPIEnv()
	cases, cmds := &fakePWCases{}, &fakePILinkCommands{}
	e.svc = WithProductIssueLinkEffects(e.svc, cases, cmds)
	return e, cases, cmds
}

func TestProductIssueLinkEffects(t *testing.T) {
	t.Run("a new link writes one case note and queues one GitHub comment", func(t *testing.T) {
		e, cases, cmds := newPIEffectsEnv()
		e.repo.linkCreated = true
		if _, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); err != nil || !created {
			t.Fatalf("created=%v err=%v", created, err)
		}
		if len(cases.notes) != 1 || !strings.HasPrefix(cases.notes[0], "Linked to product issue example-org/is#42 (PI0000001) by ") {
			t.Errorf("notes = %q", cases.notes)
		}
		if len(cmds.inputs) != 1 || cmds.inputs[0].IdempotencyKey != "case-link:link-1" || cmds.inputs[0].WorkItemID != piItem1 ||
			cmds.inputs[0].GitHubBody != "Also affects WSO2 case CS1 (linked by "+pwEmail+")." {
			t.Errorf("commands = %+v", cmds.inputs)
		}
	})
	t.Run("a same-case re-link writes nothing", func(t *testing.T) {
		e, cases, cmds := newPIEffectsEnv()
		e.repo.activeLink = "link-0"
		if _, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); err != nil || created {
			t.Fatalf("created=%v err=%v", created, err)
		}
		if len(cases.notes) != 0 || len(cmds.inputs) != 0 {
			t.Errorf("notes=%q commands=%+v", cases.notes, cmds.inputs)
		}
	})
	t.Run("a concurrent request that linked first writes nothing", func(t *testing.T) {
		e, cases, cmds := newPIEffectsEnv()
		e.repo.linkCreated = false // LinkExisting found the active link another request made
		if _, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); err != nil || created {
			t.Fatalf("created=%v err=%v", created, err)
		}
		if len(cases.notes) != 0 || len(cmds.inputs) != 0 {
			t.Errorf("notes=%q commands=%+v", cases.notes, cmds.inputs)
		}
	})
	t.Run("no refusal writes a note or a comment", func(t *testing.T) {
		refusals := map[string]func(r *fakePIRepo){
			"closed case": func(r *fakePIRepo) { r.kase.State = domain.CaseStateClosed },
			"resolved": func(r *fakePIRepo) {
				r.target = &repository.ProductIssueLinkTarget{ResolvedOrClosed: true, LinkState: "ACTIVE"}
			},
			"patch": func(r *fakePIRepo) {
				r.target = &repository.ProductIssueLinkTarget{LinkState: "ACTIVE", Labels: []string{"Type/Patch"}}
			},
			"link inactive": func(r *fakePIRepo) { r.target = &repository.ProductIssueLinkTarget{LinkState: "DELETED"} },
			"in flight":     func(r *fakePIRepo) { r.beingCreated = true },
			"not found":     func(r *fakePIRepo) { r.targetErr = &apierror.NotFoundError{Msg: "product issue not found"} },
		}
		for name, setup := range refusals {
			e, cases, cmds := newPIEffectsEnv()
			e.repo.linkCreated = true
			setup(e.repo)
			if _, _, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); err == nil {
				t.Errorf("%s: no error", name)
			}
			if len(e.repo.linkCalls) != 0 || len(cases.notes) != 0 || len(cmds.inputs) != 0 {
				t.Errorf("%s: link calls %v, notes %q, commands %+v", name, e.repo.linkCalls, cases.notes, cmds.inputs)
			}
		}
	})
	t.Run("a failing note or queue never fails the request", func(t *testing.T) {
		e, cases, cmds := newPIEffectsEnv()
		e.repo.linkCreated = true
		cases.noteErr = errors.New("note failed")
		cmds.err = errors.New("queue failed")
		if _, created, err := e.link(domain.LinkProductIssueRequest{WorkItemID: piItem1}); err != nil || !created {
			t.Fatalf("created=%v err=%v", created, err)
		}
		if len(cases.notes) != 1 || len(cmds.inputs) != 1 {
			t.Errorf("both effects must be attempted: notes=%q commands=%+v", cases.notes, cmds.inputs)
		}
	})
}

func TestProductIssueUnlinkEffects(t *testing.T) {
	t.Run("an unlink writes a case note and queues nothing", func(t *testing.T) {
		e, cases, cmds := newPIEffectsEnv()
		e.repo.unlinkOK = true
		if err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1); err != nil {
			t.Fatal(err)
		}
		if len(cases.notes) != 1 || !strings.HasPrefix(cases.notes[0], "Unlinked from product issue ") || len(cmds.inputs) != 0 {
			t.Errorf("notes=%q commands=%+v", cases.notes, cmds.inputs)
		}
	})
	t.Run("the originating link is a 409 originating_link with no note", func(t *testing.T) {
		e, cases, cmds := newPIEffectsEnv()
		e.repo.unlinkErr = repository.ErrOriginatingCaseLink
		var ce *apierror.ConflictError
		err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1)
		if !errors.As(err, &ce) || ce.Code != apierror.CodeOriginatingLink || len(cases.notes) != 0 || len(cmds.inputs) != 0 {
			t.Fatalf("err=%v notes=%q commands=%+v", err, cases.notes, cmds.inputs)
		}
	})
	t.Run("no active link is a 404 with no note", func(t *testing.T) {
		e, cases, _ := newPIEffectsEnv()
		var nfe *apierror.NotFoundError
		if err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1); !errors.As(err, &nfe) || len(cases.notes) != 0 {
			t.Fatalf("err=%v notes=%q", err, cases.notes)
		}
	})
	t.Run("a failing note never fails the unlink", func(t *testing.T) {
		e, cases, _ := newPIEffectsEnv()
		e.repo.unlinkOK = true
		cases.noteErr = errors.New("note failed")
		if err := e.svc.Unlink(pwCtx(), pwCaseID, piItem1); err != nil {
			t.Fatal(err)
		}
	})
}
