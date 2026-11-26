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
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/wso2-open-operations/cs-tools/entity-service/internal/apierror"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/domain"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/engineeringentity"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/repository"
)

// The reconcile comment pass end to end against PostgreSQL, over the rcEnv harness. Skipped
// without ENTITY_TEST_DATABASE_URL.
//
//	ENTITY_TEST_DATABASE_URL=postgres://... go test ./internal/service/ -run ProductDiscussionReconcileComments

// rcComment is a comment as GitHub lists it.
func rcComment(id int64, author, body, created, updated string) engineeringentity.IssueComment {
	return engineeringentity.IssueComment{ID: id, Body: body, AuthorLogin: &author, CreatedAt: created, UpdatedAt: updated}
}

// commentsEng lists, per issue number, what GitHub holds. The issue and board reads are not
// scripted: the missing phase of the run fails harmlessly and leaves the links as they are.
func commentsEng(list func(n, page int) ([]engineeringentity.IssueComment, error)) *fakeSyncEng {
	return &fakeSyncEng{comments: list}
}

func (e *rcEnv) openLink(n int) string {
	e.t.Helper()
	id := e.mkLinked(n, fmt.Sprintf("comments %d", n), "")
	e.exec(`UPDATE github_issue_link SET github_state = 'OPEN' WHERE work_item_id = $1::uuid`, id)
	return id
}

func (e *rcEnv) run(svc *productDiscussionSync) domain.ProductDiscussionReconcileResponse {
	e.t.Helper()
	resp, err := svc.Reconcile(e.ctx, domain.ProductDiscussionReconcileRequest{})
	if err != nil {
		e.t.Fatalf("reconcile: %v", err)
	}
	if resp.More {
		e.t.Fatalf("reconcile did not finish in one call: %+v", resp)
	}
	return resp
}

func (e *rcEnv) live(wi string) int {
	return e.count(`SELECT count(*) FROM comment WHERE work_item_id = $1::uuid AND deleted_at IS NULL`, wi)
}

func TestProductDiscussionReconcileComments_MissedCommentIsInsertedOnce(t *testing.T) {
	e := rcSeed(t)
	wi := e.openLink(1)
	eng := commentsEng(func(int, int) ([]engineeringentity.IssueComment, error) {
		return []engineeringentity.IssueComment{rcComment(9001001, "octo", "hello", "2026-11-18T10:00:00Z", "2026-11-18T10:00:00Z")}, nil
	})
	svc := e.service(eng)
	if resp := e.run(svc); resp.CommentsInserted != 1 || resp.CommentsChecked != 1 {
		t.Fatalf("first run = %+v", resp)
	}
	var typ, origin, author string
	var created time.Time
	if err := e.pool.QueryRow(e.ctx, `
		SELECT c.type::TEXT, r.origin, c.created_by, c.created_on FROM comment c JOIN comment_github_ref r ON r.comment_id = c.id
		 WHERE c.work_item_id = $1::uuid AND r.github_comment_id = 9001001`, wi).Scan(&typ, &origin, &author, &created); err != nil {
		t.Fatal(err)
	}
	if typ != "WORK_NOTE" || origin != "GITHUB" || author != "octo" || !created.Equal(time.Date(2026, 11, 18, 10, 0, 0, 0, time.UTC)) {
		t.Errorf("comment = %s %s %s %v", typ, origin, author, created)
	}
	// A later run (a new run start, so the link is eligible again) inserts nothing.
	if resp := e.run(svc); resp.CommentsInserted != 0 || resp.CommentsUpdated != 0 || resp.CommentsDeleted != 0 {
		t.Errorf("second run = %+v", resp)
	}
	if n := e.live(wi); n != 1 {
		t.Errorf("comments = %d, want 1", n)
	}
}

func TestProductDiscussionReconcileComments_EditIsAppliedOnceAndAnOlderReadChangesNothing(t *testing.T) {
	e := rcSeed(t)
	wi := e.openLink(1)
	body, updated := "first", "2026-11-18T10:00:00Z"
	eng := commentsEng(func(int, int) ([]engineeringentity.IssueComment, error) {
		return []engineeringentity.IssueComment{rcComment(9002001, "octo", body, "2026-11-18T10:00:00Z", updated)}, nil
	})
	svc := e.service(eng)
	e.run(svc)
	body, updated = "second", "2026-11-18T11:00:00Z"
	if resp := e.run(svc); resp.CommentsUpdated != 1 {
		t.Fatalf("edit run = %+v", resp)
	}
	content := func() string {
		var c string
		if err := e.pool.QueryRow(e.ctx, `SELECT content FROM comment WHERE work_item_id = $1::uuid`, wi).Scan(&c); err != nil {
			t.Fatal(err)
		}
		return c
	}
	history := func() int {
		return e.count(`SELECT count(*) FROM comment_edit_history h JOIN comment c ON c.id = h.comment_id WHERE c.work_item_id = $1::uuid`, wi)
	}
	if content() != "second" || history() != 1 {
		t.Fatalf("content=%q history=%d, want the edit and one history row", content(), history())
	}
	body, updated = "stale", "2026-11-18T10:30:00Z"
	if resp := e.run(svc); resp.CommentsUpdated != 0 {
		t.Errorf("an older read updated: %+v", resp)
	}
	if content() != "second" || history() != 1 {
		t.Errorf("content=%q history=%d after an older read, want no change", content(), history())
	}
}

func TestProductDiscussionReconcileComments_DeletionOnlyOnAFullPassThatReadEveryPage(t *testing.T) {
	e := rcSeed(t)
	wi := e.openLink(1)
	both := []engineeringentity.IssueComment{
		rcComment(9003001, "octo", "one", "2026-11-18T10:00:00Z", "2026-11-18T10:00:00Z"),
		rcComment(9003002, "octo", "two", "2026-11-18T10:01:00Z", "2026-11-18T10:01:00Z"),
	}
	list := both
	failSecondPage := false
	eng := commentsEng(func(_, page int) ([]engineeringentity.IssueComment, error) {
		if failSecondPage {
			if page == 2 {
				return nil, &engineeringentity.Error{StatusCode: 500, GitHubStatus: 422}
			}
			out := make([]engineeringentity.IssueComment, reconcileCommentPageSize)
			for i := range out {
				out[i] = rcComment(int64(9003100+i), "octo", "x", "2026-11-18T10:00:00Z", "2026-11-18T10:00:00Z")
			}
			return out, nil
		}
		return list, nil
	})
	svc := e.service(eng)
	e.run(svc)
	if e.live(wi) != 2 {
		t.Fatalf("comments = %d, want 2", e.live(wi))
	}
	// Comment two is gone from GitHub; the incremental pass leaves it.
	list = both[:1]
	if resp := e.run(svc); resp.CommentsDeleted != 0 || e.live(wi) != 2 {
		t.Fatalf("incremental pass: %+v live=%d, want no deletion", resp, e.live(wi))
	}
	// A full pass whose second page fails writes nothing and leaves both watermarks.
	e.exec(`UPDATE github_issue_link SET comments_full_synced_on = NOW() - interval '25 hours' WHERE work_item_id = $1::uuid`, wi)
	marks := func() string {
		var s string
		if err := e.pool.QueryRow(e.ctx, `SELECT concat_ws('|', comments_synced_on::text, comments_full_synced_on::text) FROM github_issue_link WHERE work_item_id = $1::uuid`, wi).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	before := marks()
	failSecondPage = true
	if resp := e.run(svc); resp.Failed == 0 || resp.CommentsDeleted != 0 {
		t.Fatalf("failed full pass: %+v", resp)
	}
	if e.live(wi) != 2 || marks() != before {
		t.Errorf("live=%d marks=%q (was %q): a partial read must write nothing", e.live(wi), marks(), before)
	}
	// A complete full pass soft-deletes comment two.
	failSecondPage = false
	if resp := e.run(svc); resp.CommentsDeleted != 1 {
		t.Fatalf("full pass: %+v", resp)
	}
	if n := e.count(`SELECT count(*) FROM comment c JOIN comment_github_ref r ON r.comment_id = c.id
		WHERE c.work_item_id = $1::uuid AND r.github_comment_id = 9003002 AND c.deleted_at IS NOT NULL AND r.deleted_on IS NOT NULL`, wi); n != 1 {
		t.Errorf("comment two was not soft-deleted on both rows")
	}
	if e.live(wi) != 1 {
		t.Errorf("live comments = %d, want 1", e.live(wi))
	}
}

func TestProductDiscussionReconcileComments_PortalEchoIsAdopted(t *testing.T) {
	e := rcSeed(t)
	wi := e.openLink(1)
	cmds := repository.NewGitHubCommandRepository(repository.NewScoped(e.pool))
	res, err := cmds.InsertPortalComment(e.ctx, repository.PortalCommentInput{
		WorkItemID: wi, Content: "from the portal", GitHubBody: "**A** (CS) wrote:\n\nfrom the portal", RequestedBy: "a@wso2.com"})
	if err != nil {
		t.Fatal(err)
	}
	eng := commentsEng(func(int, int) ([]engineeringentity.IssueComment, error) {
		return []engineeringentity.IssueComment{rcComment(9004001, "portal-bot", "**A** (CS) wrote:\n\nfrom the portal", "2026-11-18T10:00:00Z", "2026-11-18T10:00:00Z")}, nil
	})
	// No bot logins configured: only the adoption keeps the echo from being a second comment.
	if resp := e.run(e.service(eng)); resp.CommentsInserted != 0 {
		t.Errorf("an adopted echo was counted as inserted: %+v", resp)
	}
	if n := e.live(wi); n != 1 {
		t.Fatalf("comments = %d, want the portal comment only", n)
	}
	var gid *int64
	var status string
	if err := e.pool.QueryRow(e.ctx, `SELECT r.github_comment_id, g.status FROM comment_github_ref r JOIN github_command g ON g.comment_id = r.comment_id
		WHERE r.comment_id = $1::uuid`, res.Comment.ID).Scan(&gid, &status); err != nil {
		t.Fatal(err)
	}
	if gid == nil || *gid != 9004001 || status != "DELIVERED" {
		t.Errorf("ref github id = %v, command = %s", gid, status)
	}
}

func TestProductDiscussionReconcileComments_BotCommentIsNotInserted(t *testing.T) {
	e := rcSeed(t)
	wi := e.openLink(1)
	eng := commentsEng(func(int, int) ([]engineeringentity.IssueComment, error) {
		return []engineeringentity.IssueComment{
			rcComment(9005001, "portal-bot", "bot", "2026-11-18T10:00:00Z", "2026-11-18T10:00:00Z"),
			rcComment(9005002, "octo", "human", "2026-11-18T10:01:00Z", "2026-11-18T10:01:00Z")}, nil
	})
	svc := e.service(eng)
	svc.bots = botLoginSet([]string{"portal-bot"})
	if resp := e.run(svc); resp.CommentsInserted != 1 || resp.CommentsChecked != 2 {
		t.Fatalf("resp = %+v", resp)
	}
	if n := e.count(`SELECT count(*) FROM comment_github_ref r JOIN comment c ON c.id = r.comment_id WHERE c.work_item_id = $1::uuid AND r.github_comment_id = 9005001`, wi); n != 0 {
		t.Error("the bot's comment was mirrored")
	}
}

func TestProductDiscussionReconcileComments_ClosedIssuesAreFollowedForAWeek(t *testing.T) {
	e := rcSeed(t)
	old, recent := e.openLink(1), e.openLink(2)
	e.exec(`UPDATE github_issue_link SET github_state = 'CLOSED', github_closed_on = NOW() - interval '8 days' WHERE work_item_id = $1::uuid`, old)
	e.exec(`UPDATE github_issue_link SET github_state = 'CLOSED', github_closed_on = NOW() - interval '2 days' WHERE work_item_id = $1::uuid`, recent)
	var mu sync.Mutex
	read := map[int]bool{}
	eng := commentsEng(func(n, _ int) ([]engineeringentity.IssueComment, error) {
		mu.Lock()
		read[n] = true
		mu.Unlock()
		return nil, nil
	})
	e.run(e.service(eng))
	if read[1] || !read[2] {
		t.Errorf("issues read = %v, want issue 2 (closed 2 days ago) and not issue 1 (closed 8 days ago)", read)
	}
}

func TestProductDiscussionReconcileComments_OverlappingCallsAreRefused(t *testing.T) {
	e := rcSeed(t)
	e.openLink(1)
	svc := e.service(commentsEng(nil))
	release, ok, err := e.repo.TryReconcileLock(e.ctx)
	if err != nil || !ok {
		t.Fatalf("lock: ok=%v err=%v", ok, err)
	}
	eng := svc.eng.(*fakeSyncEng)
	_, err = svc.Reconcile(e.ctx, domain.ProductDiscussionReconcileRequest{})
	var ce *apierror.ConflictError
	if !errors.As(err, &ce) || ce.Code != apierror.CodeReconcileInProgress {
		t.Fatalf("err = %v, want 409 reconcile_in_progress", err)
	}
	if len(eng.calls) != 0 {
		t.Errorf("engineering calls while refused: %v", eng.calls)
	}
	release()
	if _, err := svc.Reconcile(e.ctx, domain.ProductDiscussionReconcileRequest{}); err != nil {
		t.Errorf("after the release: %v", err)
	}
}

func TestProductDiscussionReconcileComments_ConcurrentSyncsOfOneCommentMakeOneRow(t *testing.T) {
	e := rcSeed(t)
	wi := e.openLink(1)
	p := repository.CommentSyncParams{WorkItemID: wi, SyncedAt: time.Now().UTC(), SeenIDs: []int64{9007001},
		Comments: []repository.GitHubCommentInput{{GitHubCommentID: 9007001, Author: "octo", Body: "racing", CreatedOn: time.Now().UTC()}}}
	var wg sync.WaitGroup
	results := make([]repository.CommentSyncResult, 2)
	errs := make([]error, 2)
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i], errs[i] = e.repo.SyncGitHubComments(e.ctx, p)
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if results[0].Inserted+results[1].Inserted != 1 || e.live(wi) != 1 {
		t.Errorf("inserted = %d + %d, comments = %d, want exactly one", results[0].Inserted, results[1].Inserted, e.live(wi))
	}
}

// pdSetup makes the linked issue a P2 discussion with its clocks registered, created pieCreated.
func (e *rcEnv) pdSetup(wi string) {
	e.t.Helper()
	e.exec(`UPDATE product_discussion SET priority = 'P2' WHERE id = $1::uuid`, wi)
	e.exec(`UPDATE github_issue_link SET github_state = 'OPEN', github_created_on = $2, labels = '["Origin/CS", "Priority/High(P2)"]'::jsonb WHERE work_item_id = $1::uuid`, wi, pieCreated)
}

// boardEng lists the issue as a board item (so every run visits and converges it) and its comments.
func (e *rcEnv) boardEng(n int, list func(n, page int) ([]engineeringentity.IssueComment, error)) *fakeSyncEng {
	eng := &fakeSyncEng{comments: list}
	eng.items = func(_ string, board int, _ string) (engineeringentity.ProjectItemsPage, error) {
		if board != rcBoard {
			return engineeringentity.ProjectItemsPage{}, nil
		}
		it := boardItem(fmt.Sprintf("I_rc%d", n), n, "Open")
		it.Content.Repository, it.Content.Title = rcOwner+"/"+rcRepo, fmt.Sprintf("comments %d", n)
		it.Content.Labels = []string{"Origin/CS", "Priority/High(P2)"}
		it.Content.UpdatedAt = "2026-11-01T10:00:00Z"
		return engineeringentity.ProjectItemsPage{Items: []engineeringentity.ProjectItem{it}}, nil
	}
	return eng
}

func TestProductDiscussionReconcileComments_ConvergeIsIdempotent(t *testing.T) {
	e := rcSeed(t)
	sla, rule, _ := pieNewEffects(t, e.pool)
	wi := e.mkLinked(1, "comments 1", "Open")
	e.pdSetup(wi)
	t.Cleanup(func() { _, _ = e.pool.Exec(context.Background(), `DELETE FROM sla WHERE work_item_id = $1::uuid`, wi) })
	if err := sla.RegisterWorkItemClocks(e.ctx, wi); err != nil {
		t.Fatal(err)
	}
	eng := e.boardEng(1, func(int, int) ([]engineeringentity.IssueComment, error) {
		return []engineeringentity.IssueComment{rcComment(9008001, "octo", "ack", "2026-11-17T05:22:37Z", "2026-11-17T05:22:37Z")}, nil
	})
	svc := WithWorkItemSLA(e.service(eng), sla, rule)
	e.run(svc.(*productDiscussionSync))

	const finished = `(s.stage::TEXT IN ('ACHIEVED', 'BREACHED') OR NOT COALESCE(s.is_active, FALSE))`
	finishedRows := func() string {
		var s *string
		if err := e.pool.QueryRow(e.ctx, `SELECT string_agg(row_to_json(s)::text, '|' ORDER BY s.id) FROM sla s WHERE s.work_item_id = $1::uuid AND `+finished, wi).Scan(&s); err != nil {
			t.Fatal(err)
		}
		if s == nil {
			return ""
		}
		return *s
	}
	events := func() int {
		return e.count(`SELECT count(*) FROM work_item_status_event WHERE work_item_id = $1::uuid`, wi)
	}
	auditOn := e.count(`SELECT count(*) FROM pg_class WHERE relname = 'csm_audit_log'`) > 0
	audit := func() int {
		return e.count(`SELECT count(*) FROM csm_audit_log a WHERE a.table_name = 'sla' AND a.record_id IN (
			SELECT s.id::TEXT FROM sla s WHERE s.work_item_id = $1::uuid AND `+finished+`)`, wi)
	}
	rows1, events1 := finishedRows(), events()
	if rows1 == "" {
		t.Fatal("no finished clock after the comment: the acknowledgement was not converged")
	}
	audit1 := 0
	if auditOn {
		audit1 = audit()
	}
	e.run(svc.(*productDiscussionSync))
	if rows2 := finishedRows(); rows2 != rows1 {
		t.Errorf("a finished clock changed on the second run:\n%s\n%s", rows1, rows2)
	}
	if events2 := events(); events2 != events1 {
		t.Errorf("status events %d -> %d", events1, events2)
	}
	if auditOn {
		if audit2 := audit(); audit2 != audit1 {
			t.Errorf("audit rows of finished clocks %d -> %d", audit1, audit2)
		}
	} else {
		t.Log("csm_audit_log is absent in the test database: the audit part is skipped")
	}
}

// A first-response comment that reconciliation finds late acknowledges the issue exactly as
// the webhook would have: the RESPONSE clock ends in the same stage at the same time.
func TestProductDiscussionReconcileComments_LateFirstResponseMatchesTheWebhookPath(t *testing.T) {
	e := rcSeed(t)
	sla, rule, _ := pieNewEffects(t, e.pool)
	a, b := e.mkLinked(1, "comments A", "Open"), e.mkLinked(2, "comments B", "Open")
	for _, wi := range []string{a, b} {
		e.pdSetup(wi)
		wi := wi
		t.Cleanup(func() { _, _ = e.pool.Exec(context.Background(), `DELETE FROM sla WHERE work_item_id = $1::uuid`, wi) })
		if err := sla.RegisterWorkItemClocks(e.ctx, wi); err != nil {
			t.Fatal(err)
		}
	}
	created := time.Date(2026, 11, 17, 5, 22, 37, 0, time.UTC)
	// A: the webhook path, then the recalculate its follow-up runs.
	sync := repository.NewProductDiscussionSyncRepository(repository.NewScoped(e.pool))
	if _, err := sync.MirrorGitHubComment(e.ctx, repository.GitHubCommentInput{WorkItemID: a, GitHubCommentID: 9009001, Author: "octo", Body: "ack", CreatedOn: created, UpdatedOn: &created}); err != nil {
		t.Fatal(err)
	}
	if err := sla.RecalculateWorkItemClocks(e.ctx, a); err != nil {
		t.Fatal(err)
	}
	// B: only the reconcile pass sees it.
	eng := &fakeSyncEng{comments: func(n, _ int) ([]engineeringentity.IssueComment, error) {
		if n == 2 {
			return []engineeringentity.IssueComment{rcComment(9009002, "octo", "ack", "2026-11-17T05:22:37Z", "2026-11-17T05:22:37Z")}, nil
		}
		return nil, nil
	}}
	e.run(WithWorkItemSLA(e.service(eng), sla, rule).(*productDiscussionSync))
	response := func(wi string) (string, *time.Time) {
		var stage string
		var end *time.Time
		if err := e.pool.QueryRow(e.ctx, `SELECT s.stage::TEXT, s.end_on FROM sla s JOIN sla_policy sp ON sp.id = s.sla_policy_id
			WHERE s.work_item_id = $1::uuid AND sp.target = 'RESPONSE'`, wi).Scan(&stage, &end); err != nil {
			t.Fatal(err)
		}
		return stage, end
	}
	sa, ea := response(a)
	sb, eb := response(b)
	if sa != "ACHIEVED" || ea == nil || sb != sa || eb == nil || !eb.Equal(*ea) {
		t.Errorf("RESPONSE clocks: webhook path %s %v, reconcile path %s %v", sa, ea, sb, eb)
	}
}
