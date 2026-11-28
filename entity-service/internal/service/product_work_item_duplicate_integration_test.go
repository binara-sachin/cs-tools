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
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/apierror"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/auth"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/domain"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/engineeringentity"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/repository"
)

// A create whose answer was lost must not leave a duplicate issue (a new key from a
// reopened dialog continues the unfinished request) or an orphan (the reconcile
// finishes or abandons it), against PostgreSQL with a fake engineering entity.
// Skipped without ENTITY_TEST_DATABASE_URL.

const (
	pwdCase2ID = "77000000-0000-4000-8000-0000000000c2"
	pwdTitle   = "Same title after a lost answer"
	pwdOther   = "other.engineer@wso2.com"
)

type pwdEnv struct {
	pool *pgxpool.Pool
	svc  ProductWorkItemService
	eng  *fakePWEng
	next int // the next GitHub issue number the fake creates
}

func newPWDEnv(t *testing.T) *pwdEnv {
	t.Helper()
	pool := pwiPool(t)
	pwiSeed(t, pool)
	// A second case on the same account, project and deployed product.
	if _, err := pool.Exec(context.Background(), `INSERT INTO work_item (id, created_on, updated_on, created_by, updated_by, number, wso2_id, subject, type, account_id, project_id, deployment_id, deployed_product_id)
		   VALUES ($1, now(), now(), 'test', 'test', 'PWI-CASE-2', 'PWI-WSO2-2', 'pwi case 2', 'CASE', $2, $3, $4, $5)`, pwdCase2ID, pwiAccountID, pwiProjectID, pwiDeployID, pwiDPID); err != nil {
		t.Fatalf("seed second case: %v", err)
	}
	if _, err := pool.Exec(context.Background(), `INSERT INTO "case" (id, autoclose_enabled, state) VALUES ($1, false, 'OPEN')`, pwdCase2ID); err != nil {
		t.Fatalf("seed second case: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM work_item_creation_request WHERE case_id = $1`, pwdCase2ID)
	})
	e := &pwdEnv{pool: pool, eng: &fakePWEng{}, next: 300}
	e.svc = NewProductWorkItemService(e.eng, repository.NewProductWorkItemRepository(repository.NewScoped(pool)),
		repository.NewProductRepoMappingRepository(pool),
		NewCaseService(repository.NewCaseRepository(repository.NewScoped(pool)), repository.NewUserRepository(pool), nil, internalAccess{}, repository.NewProjectContactRepository(pool)),
		internalAccess{})
	e.arm()
	return e
}

// arm makes the next create succeed on GitHub with a fresh issue number.
func (e *pwdEnv) arm() {
	e.next++
	node := "I_pwd" + time.Now().Format("150405.000000") + string(rune('a'+e.next%26))
	e.eng.createErr = nil
	e.eng.createRef = engineeringentity.IssueRef{ID: int64(e.next), NodeID: node, Number: e.next}
	e.eng.detail = engineeringentity.IssueDetail{NodeID: node, Number: e.next, HTMLURL: "https://github.com/pwi-org/pwi-repo/issues/" + strconv.Itoa(e.next),
		CreatedAt: "2026-11-18T10:00:00Z"}
}

func pwdCtx(email string) context.Context {
	return repository.WithSystemIdentity(auth.WithIdentity(context.Background(), auth.Identity{Validated: true, UserEmail: email}))
}

func pwdReq(caseID, key, title string) domain.CreateProductWorkItemRequest {
	return domain.CreateProductWorkItemRequest{CaseID: caseID, IdempotencyKey: key, Title: title, Description: "It fails.",
		IssueTypeLabel: "Type/Discussion", PriorityLevel: "Priority/High", UpdateLevel: "U7"}
}

// lose runs a create whose answer GitHub's side never delivers: the engineering
// entity times out. withIssue says whether the issue exists on GitHub anyway.
func (e *pwdEnv) lose(t *testing.T, email, caseID, key, title string, withIssue bool) {
	t.Helper()
	n := len(e.eng.createCalls)
	e.eng.createErr = errors.New("timeout")
	_, _, err := e.svc.CreateProductWorkItem(pwdCtx(email), pwdReq(caseID, key, title))
	wantStatus(t, err, 502)
	if len(e.eng.createCalls) != n+1 {
		t.Fatalf("the lost create did not reach GitHub")
	}
	if withIssue {
		body := e.eng.createCalls[n].body
		e.eng.list = append(e.eng.list, engineeringentity.IssueDetail{Number: e.next, Title: title, Body: &body, NodeID: e.eng.detail.NodeID})
	}
	e.arm()
}

func (e *pwdEnv) age(t *testing.T, caseID, key, created, updated string) {
	t.Helper()
	if _, err := e.pool.Exec(context.Background(), `UPDATE work_item_creation_request SET created_on = NOW() - $3::interval, updated_on = NOW() - $4::interval
		WHERE case_id = $1::uuid AND idempotency_key = $2`, caseID, key, created, updated); err != nil {
		t.Fatal(err)
	}
}

func (e *pwdEnv) pdCount(t *testing.T) int {
	return pwiCount(t, e.pool, `SELECT count(*) FROM work_item WHERE account_id = $1::uuid AND type = 'PRODUCT_DISCUSSION'`, pwiAccountID)
}

func TestProductWorkItemDuplicate_NewKeyAfterLostAnswerFilesOneIssue(t *testing.T) {
	e := newPWDEnv(t)
	e.lose(t, pwEmail, pwiCaseID, "pwd-1", pwdTitle, true)
	e.age(t, pwiCaseID, "pwd-1", "3 minutes", "3 minutes") // past the ambiguous lease, within 15 minutes

	resp, created, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), pwdReq(pwiCaseID, "pwd-2", pwdTitle))
	if err != nil || !created || resp.WorkItem == nil {
		t.Fatalf("new key: created=%v err=%v resp=%+v", created, err, resp)
	}
	if len(e.eng.createCalls) != 1 || e.pdCount(t) != 1 {
		t.Fatalf("one GitHub issue and one work item expected: creates=%d work items=%d", len(e.eng.createCalls), e.pdCount(t))
	}
	// Both keys answer with the same work item, as a replay.
	for _, key := range []string{"pwd-1", "pwd-2"} {
		again, created, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), pwdReq(pwiCaseID, key, pwdTitle))
		if err != nil || created || again.WorkItem == nil || again.WorkItem.ID != resp.WorkItem.ID || again.Issue != resp.Issue {
			t.Errorf("replay %s: created=%v err=%v resp=%+v want work item %s", key, created, err, again, resp.WorkItem.ID)
		}
	}
	// How the new key is recorded: COMPLETED, pointing at the same work item, noting the other request.
	var status string
	var wi, note, ghOwner *string
	if err := e.pool.QueryRow(context.Background(), `SELECT status, work_item_id::text, error, github_owner FROM work_item_creation_request WHERE case_id = $1::uuid AND idempotency_key = 'pwd-2'`, pwiCaseID).
		Scan(&status, &wi, &note, &ghOwner); err != nil {
		t.Fatal(err)
	}
	if status != "COMPLETED" || wi == nil || *wi != resp.WorkItem.ID || note == nil || len(*note) < 10 || (*note)[:9] != "served by" || ghOwner != nil {
		t.Errorf("new key's row: status=%s work item=%v note=%v github_owner=%v", status, wi, note, ghOwner)
	}
	if n := pwiCount(t, e.pool, `SELECT count(*) FROM comment WHERE work_item_id = $1::uuid AND type = 'WORK_NOTE'`, pwiCaseID); n != 1 {
		t.Errorf("work notes = %d, want 1", n)
	}
}

func TestProductWorkItemDuplicate_NotADuplicateFilesANewIssue(t *testing.T) {
	for _, tc := range []struct {
		name   string
		setup  func(*testing.T, *pwdEnv)
		email  string
		caseID string
		title  string
	}{
		{"different user", nil, pwdOther, pwiCaseID, pwdTitle},
		{"different case", nil, pwEmail, pwdCase2ID, pwdTitle},
		{"different title", nil, pwEmail, pwiCaseID, pwdTitle + " (changed)"},
		{"older than 15 minutes", func(t *testing.T, e *pwdEnv) { e.age(t, pwiCaseID, "pwd-1", "20 minutes", "20 minutes") }, pwEmail, pwiCaseID, pwdTitle},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newPWDEnv(t)
			e.lose(t, pwEmail, pwiCaseID, "pwd-1", pwdTitle, true)
			e.age(t, pwiCaseID, "pwd-1", "3 minutes", "3 minutes")
			if tc.setup != nil {
				tc.setup(t, e)
			}
			resp, created, err := e.svc.CreateProductWorkItem(pwdCtx(tc.email), pwdReq(tc.caseID, "pwd-2", tc.title))
			if err != nil || !created || resp.WorkItem == nil {
				t.Fatalf("created=%v err=%v resp=%+v", created, err, resp)
			}
			if len(e.eng.createCalls) != 2 {
				t.Errorf("creates = %d, want a new issue (2 in all)", len(e.eng.createCalls))
			}
		})
	}
}

func TestProductWorkItemDuplicate_FinishedEarlierRequestIsNotADuplicate(t *testing.T) {
	e := newPWDEnv(t)
	first, _, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), pwdReq(pwiCaseID, "pwd-1", pwdTitle))
	if err != nil {
		t.Fatal(err)
	}
	e.arm()
	second, created, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), pwdReq(pwiCaseID, "pwd-2", pwdTitle))
	if err != nil || !created || second.WorkItem == nil || second.WorkItem.ID == first.WorkItem.ID {
		t.Fatalf("second: created=%v err=%v resp=%+v", created, err, second)
	}
	if len(e.eng.createCalls) != 2 || e.pdCount(t) != 2 {
		t.Errorf("two discussions with one title are legitimate: creates=%d work items=%d", len(e.eng.createCalls), e.pdCount(t))
	}
}

func TestProductWorkItemDuplicate_OtherRequestInFlightIs409(t *testing.T) {
	e := newPWDEnv(t)
	e.lose(t, pwEmail, pwiCaseID, "pwd-1", pwdTitle, true)
	// Left as the lost create left it: touched seconds ago, inside the ambiguous lease.
	_, _, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), pwdReq(pwiCaseID, "pwd-2", pwdTitle))
	var ce *apierror.ConflictError
	if !errors.As(err, &ce) || ce.Code != apierror.CodeRequestInProgress {
		t.Fatalf("err = %v, want 409 %s", err, apierror.CodeRequestInProgress)
	}
	if len(e.eng.createCalls) != 1 || e.pdCount(t) != 0 {
		t.Errorf("nothing may be filed: creates=%d work items=%d", len(e.eng.createCalls), e.pdCount(t))
	}
}

func TestProductWorkItemRecovery_FinishesAnOrphanWhoseIssueExists(t *testing.T) {
	e := newPWDEnv(t)
	e.lose(t, pwEmail, pwiCaseID, "pwd-1", pwdTitle, true)
	rec := AsProductCreationRecovery(e.svc)
	sync := &productDiscussionSync{now: time.Now, reserve: 15 * time.Second, defaultBudget: 30 * time.Second, creations: rec}

	run := func() domain.ProductDiscussionReconcileResponse {
		var resp domain.ProductDiscussionReconcileResponse
		r := &reconcileRun{resp: &resp, budget: sync.newBudget(context.Background()), limit: 500}
		if next, _, err := sync.creationsPhase(context.Background(), r, &reconcileCursor{Phase: phaseCreations}); err != nil || next != nil {
			t.Fatalf("phase: next=%v err=%v", next, err)
		}
		return resp
	}
	// Younger than 10 minutes: left alone.
	if got := run(); got.CreationsRecovered+got.CreationsAbandoned+got.Failed != 0 {
		t.Fatalf("a fresh request was touched: %+v", got)
	}
	e.age(t, pwiCaseID, "pwd-1", "30 minutes", "30 minutes")
	if got := run(); got.CreationsRecovered != 1 || got.CreationsAbandoned != 0 || got.Failed != 0 {
		t.Fatalf("recovery: %+v", got)
	}
	if len(e.eng.createCalls) != 1 || e.pdCount(t) != 1 {
		t.Errorf("recovery must not create: creates=%d work items=%d", len(e.eng.createCalls), e.pdCount(t))
	}
	var status string
	if err := e.pool.QueryRow(context.Background(), `SELECT status FROM work_item_creation_request WHERE case_id = $1::uuid AND idempotency_key = 'pwd-1'`, pwiCaseID).Scan(&status); err != nil || status != "COMPLETED" {
		t.Errorf("status = %s err=%v", status, err)
	}
	// Registered as the create path does: link, case link, work note.
	if n := pwiCount(t, e.pool, `SELECT count(*) FROM github_issue_link gl JOIN work_item w ON w.id = gl.work_item_id WHERE w.account_id = $1::uuid`, pwiAccountID); n != 1 {
		t.Errorf("links = %d", n)
	}
	if n := pwiCount(t, e.pool, `SELECT count(*) FROM work_item_link WHERE to_id = $1::uuid AND kind = 'AFFECTS' AND source = 'CREATION'`, pwiCaseID); n != 1 {
		t.Errorf("case links = %d", n)
	}
	if n := pwiCount(t, e.pool, `SELECT count(*) FROM comment WHERE work_item_id = $1::uuid AND type = 'WORK_NOTE'`, pwiCaseID); n != 1 {
		t.Errorf("work notes = %d", n)
	}
	// Idempotent: the next run has nothing to do, and the key's replay answers.
	if got := run(); got.CreationsRecovered+got.CreationsAbandoned+got.Failed != 0 {
		t.Errorf("second run: %+v", got)
	}
	if _, created, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), pwdReq(pwiCaseID, "pwd-1", pwdTitle)); err != nil || created {
		t.Errorf("replay: created=%v err=%v", created, err)
	}
}

func TestProductWorkItemRecovery_AbandonsAnOrphanWithoutAnIssue(t *testing.T) {
	e := newPWDEnv(t)
	e.lose(t, pwEmail, pwiCaseID, "pwd-1", pwdTitle, false)
	e.age(t, pwiCaseID, "pwd-1", "30 minutes", "30 minutes")
	sync := &productDiscussionSync{now: time.Now, reserve: 15 * time.Second, defaultBudget: 30 * time.Second, creations: AsProductCreationRecovery(e.svc)}
	run := func() domain.ProductDiscussionReconcileResponse {
		var resp domain.ProductDiscussionReconcileResponse
		r := &reconcileRun{resp: &resp, budget: sync.newBudget(context.Background()), limit: 500}
		if _, _, err := sync.creationsPhase(context.Background(), r, &reconcileCursor{Phase: phaseCreations}); err != nil {
			t.Fatal(err)
		}
		return resp
	}
	if got := run(); got.CreationsAbandoned != 1 || got.CreationsRecovered != 0 || got.Failed != 0 {
		t.Fatalf("abandon: %+v", got)
	}
	var status string
	if err := e.pool.QueryRow(context.Background(), `SELECT status FROM work_item_creation_request WHERE case_id = $1::uuid AND idempotency_key = 'pwd-1'`, pwiCaseID).Scan(&status); err != nil || status != "FAILED" {
		t.Errorf("status = %s err=%v", status, err)
	}
	if e.pdCount(t) != 0 || len(e.eng.createCalls) != 1 {
		t.Errorf("abandoning must file nothing: work items=%d creates=%d", e.pdCount(t), len(e.eng.createCalls))
	}
	if got := run(); got.CreationsAbandoned+got.CreationsRecovered+got.Failed != 0 {
		t.Errorf("second run: %+v", got)
	}
}

func TestProductWorkItemRecovery_LeavesRequestsOutsideTheWindow(t *testing.T) {
	e := newPWDEnv(t)
	e.lose(t, pwEmail, pwiCaseID, "pwd-1", pwdTitle, true)
	e.age(t, pwiCaseID, "pwd-1", "8 days", "8 days")
	got, err := repository.NewProductWorkItemRepository(repository.NewScoped(e.pool)).ListStaleCreations(context.Background(), "", productRecoverAfter, productRecoverWithin, 20)
	if err != nil || len(got) != 0 {
		t.Fatalf("a request older than 7 days was listed: %v %v", got, err)
	}
}

// The row of an unfinished creation request keeps the kind and the title and nothing of the
// issue's text, in every state; a retry under a new key creates with the CURRENT call's text.
func TestProductWorkItemCreationSnapshot_HoldsNoIssueTextAtAnyState(t *testing.T) {
	const secret1, secret2 = "SECRET-DESCRIPTION-ONE", "SECOND-CALL-DESCRIPTION"
	e := newPWDEnv(t)
	row := func(key string) (whole string, response map[string]any, status string) {
		t.Helper()
		var raw []byte
		if err := e.pool.QueryRow(context.Background(), `SELECT row_to_json(r)::text, r.status, r.response FROM work_item_creation_request r
			WHERE case_id = $1::uuid AND idempotency_key = $2`, pwiCaseID, key).Scan(&whole, &status, &raw); err != nil {
			t.Fatal(err)
		}
		if len(raw) > 0 {
			_ = json.Unmarshal(raw, &response)
		}
		return
	}
	noText := func(when, key string) {
		t.Helper()
		whole, _, _ := row(key)
		for _, text := range []string{secret1, secret2, "It fails.", "ReproducingSteps"} {
			if strings.Contains(whole, text) {
				t.Errorf("%s: the creation request row holds issue text %q: %s", when, text, whole)
			}
		}
	}
	lostReq := pwdReq(pwiCaseID, "pwd-1", pwdTitle)
	lostReq.Description, lostReq.ReproducingSteps = secret1, secret1

	// PENDING: the create ended without an answer.
	e.eng.createErr = errors.New("timeout")
	if _, _, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), lostReq); err == nil {
		t.Fatal("the lost create answered")
	}
	whole, response, status := row("pwd-1")
	if status != "PENDING" || len(response) != 2 || response["kind"] != "PRODUCT_DISCUSSION" || response["title"] != pwdTitle {
		t.Fatalf("PENDING snapshot = %v (%s), want only kind and title", response, whole)
	}
	noText("pending", "pwd-1")

	// A new key continues that request, creating with this call's own description.
	e.age(t, pwiCaseID, "pwd-1", "3 minutes", "3 minutes")
	e.arm()
	second := pwdReq(pwiCaseID, "pwd-2", pwdTitle)
	second.Description = secret2
	if _, created, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), second); err != nil || !created {
		t.Fatalf("continued request: created=%v err=%v", created, err)
	}
	last := e.eng.createCalls[len(e.eng.createCalls)-1].body
	if !strings.Contains(last, secret2) || strings.Contains(last, secret1) {
		t.Errorf("the continued create used a stored description: %q", last)
	}
	for _, key := range []string{"pwd-1", "pwd-2"} {
		noText("completed", key)
		if _, resp, st := row(key); st != "COMPLETED" || resp["message"] == nil {
			t.Errorf("%s: status %s response %v, want COMPLETED with the answer", key, st, resp)
		}
	}

	// FAILED after the reconcile abandons an orphan: no snapshot is kept.
	e.arm()
	orphan := pwdReq(pwiCaseID, "pwd-3", "Another title")
	orphan.Description = secret1
	e.eng.createErr = errors.New("timeout")
	if _, _, err := e.svc.CreateProductWorkItem(pwdCtx(pwEmail), orphan); err == nil {
		t.Fatal("the lost create answered")
	}
	e.age(t, pwiCaseID, "pwd-3", "30 minutes", "30 minutes")
	sync := &productDiscussionSync{now: time.Now, reserve: 15 * time.Second, defaultBudget: 30 * time.Second, creations: AsProductCreationRecovery(e.svc)}
	var resp domain.ProductDiscussionReconcileResponse
	r := &reconcileRun{resp: &resp, budget: sync.newBudget(context.Background()), limit: 500}
	if _, _, err := sync.creationsPhase(context.Background(), r, &reconcileCursor{Phase: phaseCreations}); err != nil || resp.CreationsAbandoned != 1 {
		t.Fatalf("abandon: %+v err=%v", resp, err)
	}
	if whole, response, status := row("pwd-3"); status != "FAILED" || response != nil {
		t.Errorf("abandoned row: status %s response %v (%s), want FAILED and no snapshot", status, response, whole)
	}
	noText("abandoned", "pwd-3")
}
