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
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/wso2-open-operations/cs-tools/entity-service/internal/repository"
)

// The two-clock scheme of migration 0312 (an Acknowledgement/Response clock and a Resolution
// clock per priority) end to end against PostgreSQL, on the environment of
// sla_product_discussion_integration_test.go. Skipped without ENTITY_TEST_DATABASE_URL.

const (
	pdAckP0   = "Product Discussion P0 Response"
	pdAckP1   = "Product Discussion P1 Acknowledgement"
	pdAckP2   = "Product Discussion P2 Acknowledgement"
	pdAckP3   = "Product Discussion P3 Acknowledgement"
	pdResP1   = "Product Discussion P1 Resolution"
	pdResP2   = "Product Discussion P2 Resolution"
	pdResP3   = "Product Discussion P3 Resolution"
	pdOldP1   = "Product Discussion P1"
	pdGHRefID = 770000000000
)

// comment stores a GitHub-mirrored comment the way the webhook does (a WORK_NOTE with a
// comment_github_ref): origin is GITHUB or PORTAL, deleted marks it soft-deleted on GitHub.
func (e *pdSLAEnv) comment(at time.Time, login, origin string, deleted bool) {
	e.t.Helper()
	e.seq++
	var id string
	if err := e.pool.QueryRow(e.ctx, `
		INSERT INTO comment (created_on, created_by, type, work_item_id, content)
		VALUES ($1, $2, 'WORK_NOTE', $3::uuid, 'sla ack test') RETURNING id::TEXT`, at, login, pdSLAWorkItemID).Scan(&id); err != nil {
		e.t.Fatal(err)
	}
	e.exec(`INSERT INTO comment_github_ref (comment_id, github_comment_id, origin, author_login, github_updated_on)
	        VALUES ($1::uuid, $2, $3, $4, $5)`, id, int64(pdGHRefID+e.seq), origin, login, at)
	if deleted {
		e.exec(`UPDATE comment_github_ref SET deleted_on = $2 WHERE comment_id = $1::uuid`, id, at.Add(time.Minute))
		e.exec(`UPDATE comment SET deleted_at = $2 WHERE id = $1::uuid`, id, at.Add(time.Minute))
	}
}

func (e *pdSLAEnv) recalc(now time.Time) {
	e.t.Helper()
	e.now = now
	if err := e.svc.RecalculateWorkItemClocks(e.ctx, pdSLAWorkItemID); err != nil {
		e.t.Fatalf("recalculate: %v", err)
	}
}

func (e *pdSLAEnv) rowNamed(name string) pdRow {
	e.t.Helper()
	var out []pdRow
	for _, r := range e.allRows() {
		if r.policy == name {
			out = append(out, r)
		}
	}
	if len(out) != 1 {
		e.t.Fatalf("want exactly one %q row, got %+v", name, out)
	}
	return out[0]
}

func (e *pdSLAEnv) names() []string {
	var out []string
	for _, r := range e.allRows() {
		out = append(out, r.policy)
	}
	return out
}

// retiredPolicy is the policy row retired by migration 0312, as the old engine would have bound it.
func (e *pdSLAEnv) retiredPolicy(name string) repository.SLAPolicyRef {
	e.t.Helper()
	var p repository.SLAPolicyRef
	var secs float64
	if err := e.pool.QueryRow(e.ctx, `SELECT id::TEXT, name, EXTRACT(EPOCH FROM duration)::float8, COALESCE(schedule, '')
		FROM sla_policy WHERE applies_to = 'PRODUCT_DISCUSSION' AND name = $1 AND NOT is_active`, name).Scan(&p.ID, &p.Name, &secs, &p.Schedule); err != nil {
		e.t.Fatal(err)
	}
	p.Duration = time.Duration(secs) * time.Second
	return p
}

// openOldClock inserts the open clock the 0307 engine would hold for the retired policy.
func (e *pdSLAEnv) openOldClock(name string, start time.Time) {
	e.t.Helper()
	if ok, err := e.svc.repo.RegisterWorkItemClock(e.ctx, pdSLAWorkItemID, e.retiredPolicy(name), start); err != nil || !ok {
		e.t.Fatalf("register the retired policy's clock: %v %v", ok, err)
	}
}

func (e *pdSLAEnv) setBoard(status string) {
	e.exec(`UPDATE github_issue_link SET board_status = $2 WHERE work_item_id = $1::uuid`, pdSLAWorkItemID, status)
}

func (e *pdSLAEnv) snapshot() []string {
	e.t.Helper()
	rs, err := e.pool.Query(e.ctx, `SELECT to_jsonb(s)::TEXT FROM sla s WHERE work_item_id = $1::uuid ORDER BY id`, pdSLAWorkItemID)
	if err != nil {
		e.t.Fatal(err)
	}
	defer rs.Close()
	var out []string
	for rs.Next() {
		var j string
		if err := rs.Scan(&j); err != nil {
			e.t.Fatal(err)
		}
		out = append(out, j)
	}
	return out
}

// Each priority gets exactly the clocks of the owner's table.
func TestProductDiscussionTwoClockIntegration_ClocksPerPriority(t *testing.T) {
	for _, tc := range []struct {
		name     string
		priority *string
		want     []string
		schedule string
	}{
		{"P0", pdP("P0"), []string{pdAckP0}, "CS 24x7"},
		{"P1", pdP("P1"), []string{pdAckP1, pdResP1}, "CS 24x7"},
		{"P2", pdP("P2"), []string{pdAckP2, pdResP2}, "CS 12x5 IST"},
		{"P3", pdP("P3"), []string{pdAckP3, pdResP3}, "CS 12x5 IST"},
		{"no priority (a Feature Request)", nil, nil, ""},
		{"unrecognised priority", pdP("P4"), nil, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newPDSLAEnv(t)
			created := pdAt(6, 10, 0)
			e.seed(tc.priority, created)
			e.now = created
			e.register()
			e.register() // registering twice adds nothing
			if got := e.names(); !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("clocks = %v, want %v", got, tc.want)
			}
			for _, r := range e.allRows() {
				if r.stage != "IN_PROGRESS" || !r.startOn.Equal(created) || r.schedule != tc.schedule {
					t.Errorf("%s: %+v", r.policy, r)
				}
			}
		})
	}
}

// The acknowledgement completes the RESPONSE clock at the first qualifying comment's time.
func TestProductDiscussionTwoClockIntegration_ResponseMetAtTheFirstQualifyingComment(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0) // Friday
	e.seed(pdP("P1"), created)
	e.now = created
	e.register()

	// A comment by the portal's own login (any case) and a portal-written comment (origin
	// PORTAL, also its adopted GitHub echo) do not acknowledge.
	e.comment(pdAt(6, 11, 0), "Portal-Bot", "GITHUB", false)
	e.comment(pdAt(6, 11, 30), "alice", "PORTAL", false)
	e.recalc(pdAt(6, 12, 0))
	e.rowNamed(pdAckP1).check(t, "not acknowledged", pdWant{policy: pdAckP1, stage: "IN_PROGRESS", start: created, elapsed: 2 * pdH, remaining: 6 * pdH, pct: 25})

	// The first qualifying comment, since deleted on GitHub: a deletion does not un-acknowledge.
	e.comment(pdAt(6, 13, 0), "alice", "GITHUB", true)
	e.recalc(pdAt(6, 14, 0))
	met := pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 13, 0)), elapsed: 3 * pdH, remaining: 5 * pdH, pct: 37.5}
	e.rowNamed(pdAckP1).check(t, "met", met)
	e.rowNamed(pdResP1).check(t, "resolution keeps running", pdWant{policy: pdResP1, stage: "IN_PROGRESS", start: created, elapsed: 4 * pdH, remaining: 20 * pdH, pct: 100.0 / 6})

	// A later second comment changes nothing, and nothing registers a second response clock.
	e.comment(pdAt(6, 15, 0), "bob", "GITHUB", false)
	e.recalc(pdAt(6, 16, 0))
	e.recalc(pdAt(6, 17, 0))
	e.rowNamed(pdAckP1).check(t, "second comment", met)
	if got := e.names(); !reflect.DeepEqual(got, []string{pdAckP1, pdResP1}) {
		t.Errorf("clocks = %v", got)
	}
}

func TestProductDiscussionTwoClockIntegration_ResponseBreachesWhenTheFirstCommentIsLate(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P1"), created)
	e.now = created
	e.register()
	e.comment(pdAt(6, 20, 0), "alice", "GITHUB", false) // 10h after creation, the target is 8h
	e.recalc(pdAt(6, 21, 0))
	e.rowNamed(pdAckP1).check(t, "late", pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 20, 0)), elapsed: 10 * pdH, remaining: 0, pct: 125, breached: true})
}

func TestProductDiscussionTwoClockIntegration_ResponsePausesAndStops(t *testing.T) {
	t.Run("pauses on WOC, resumes, and stops on resolve before any acknowledgement", func(t *testing.T) {
		e := newPDSLAEnv(t)
		created := pdAt(6, 10, 0)
		e.seed(pdP("P1"), created)
		e.now = created
		e.register()
		e.mustDeliver(pdBoardEv("WAITING_ON_CS", pdAt(6, 11, 0)))
		e.rowNamed(pdAckP1).check(t, "paused", pdWant{policy: pdAckP1, stage: "PAUSED", start: created, paused: pdTP(pdAt(6, 11, 0)), elapsed: 1 * pdH, remaining: 7 * pdH, pct: 12.5})
		e.rowNamed(pdResP1).check(t, "resolution paused too", pdWant{policy: pdResP1, stage: "PAUSED", start: created, paused: pdTP(pdAt(6, 11, 0)), elapsed: 1 * pdH, remaining: 23 * pdH, pct: 100.0 / 24})
		e.mustDeliver(pdBoardEv("WAITING_ON_PRODUCT_TEAM", pdAt(6, 13, 0)))
		e.rowNamed(pdAckP1).check(t, "resumed", pdWant{policy: pdAckP1, stage: "IN_PROGRESS", start: created, pause: 2 * pdH, bpause: 2 * pdH, elapsed: 1 * pdH, remaining: 7 * pdH, pct: 12.5})
		e.mustDeliver(pdBoardEv("RESOLVED", pdAt(6, 15, 0)))
		stopped := pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 15, 0)), pause: 2 * pdH, bpause: 2 * pdH, elapsed: 3 * pdH, remaining: 5 * pdH, pct: 37.5}
		e.rowNamed(pdAckP1).check(t, "resolved before any acknowledgement", stopped)
		// A comment after the resolve does not change the result.
		e.comment(pdAt(6, 16, 0), "alice", "GITHUB", false)
		e.recalc(pdAt(6, 17, 0))
		e.rowNamed(pdAckP1).check(t, "comment after the resolve", stopped)
		if got := e.names(); !reflect.DeepEqual(got, []string{pdAckP1, pdResP1}) {
			t.Errorf("clocks = %v", got)
		}
	})
	t.Run("acknowledged during a WOC pause", func(t *testing.T) {
		e := newPDSLAEnv(t)
		created := pdAt(6, 10, 0)
		e.seed(pdP("P1"), created)
		e.now = created
		e.register()
		e.mustDeliver(pdBoardEv("WAITING_ON_CS", pdAt(6, 11, 0)))
		e.comment(pdAt(6, 12, 0), "alice", "GITHUB", false)
		e.recalc(pdAt(6, 13, 0))
		e.rowNamed(pdAckP1).check(t, "ack while paused", pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), pause: 1 * pdH, bpause: 1 * pdH, elapsed: 1 * pdH, remaining: 7 * pdH, pct: 12.5})
	})
	t.Run("stops on a GitHub close", func(t *testing.T) {
		e := newPDSLAEnv(t)
		created := pdAt(6, 10, 0)
		e.seed(pdP("P1"), created)
		e.now = created
		e.register()
		e.mustDeliver(pdGHClose(pdAt(6, 12, 0)))
		e.rowNamed(pdAckP1).check(t, "closed", pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), elapsed: 2 * pdH, remaining: 6 * pdH, pct: 25})
	})
}

// P2 and P3 acknowledgement: 12 business hours on CS 12x5 IST (Mon-Fri 09:00-21:00 IST),
// spanning a weekend. Created Friday 18:00 IST: 3h to the end of Friday, nothing on the
// weekend, so the target is reached at Monday 18:00 IST.
func TestProductDiscussionTwoClockIntegration_ResponseAcrossAWeekend(t *testing.T) {
	for _, tc := range []struct {
		priority string
		ack      string
	}{{"P2", pdAckP2}, {"P3", pdAckP3}} {
		t.Run(tc.priority, func(t *testing.T) {
			e := newPDSLAEnv(t)
			created := pdIST(6, 18, 0)
			e.seed(pdP(tc.priority), created)
			e.now = created
			e.register()
			e.recalc(pdIST(9, 17, 0)) // Monday 17:00: 3h + 8h = 11h, still within the 12h
			e.rowNamed(tc.ack).check(t, "before the target", pdWant{policy: tc.ack, stage: "IN_PROGRESS", start: created, elapsed: 11 * pdH, remaining: 1 * pdH, pct: 11.0 / 12 * 100})
			e.comment(pdIST(9, 19, 0), "alice", "GITHUB", false) // 3h + 10h = 13h
			e.recalc(pdIST(9, 20, 0))
			e.rowNamed(tc.ack).check(t, "late", pdWant{policy: tc.ack, stage: "ACHIEVED", start: created, end: pdTP(pdIST(9, 19, 0)), elapsed: 13 * pdH, remaining: 0, pct: 13.0 / 12 * 100, breached: true})
		})
	}
}

// A priority change cancels both open clocks of the old priority at the change time and
// registers the new priority's clock back-dated to creation (P-11/P-45).
func TestProductDiscussionTwoClockIntegration_PriorityChangeP2ToP0(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdIST(2, 10, 0) // Monday 10:00 IST
	e.seed(pdP("P2"), created)
	e.now = created
	e.register()
	e.mustDeliver(pdBoardEv("WAITING_ON_CS", pdIST(2, 12, 0)))
	e.mustDeliver(pdBoardEv("WAITING_ON_PRODUCT_TEAM", pdIST(3, 10, 0)))

	at := pdIST(3, 14, 0)
	e.now = pdIST(3, 16, 0)
	e.exec(`UPDATE product_discussion SET priority = 'P0' WHERE id = $1::uuid`, pdSLAWorkItemID)
	if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, at); err != nil {
		t.Fatal(err)
	}
	if got := e.names(); !reflect.DeepEqual(got, []string{pdAckP0, pdAckP2, pdResP2}) {
		t.Fatalf("clocks = %v", got)
	}
	// Cancelled at the change: business Mon 11h + Tue 5h = 16h, pause 10h, consumed 6h.
	e.rowNamed(pdAckP2).check(t, "old P2 acknowledgement", pdWant{policy: pdAckP2, stage: "CANCELLED", start: created, end: pdTP(at), pause: 22 * pdH, bpause: 10 * pdH, elapsed: 6 * pdH, remaining: 6 * pdH, pct: 50})
	e.rowNamed(pdResP2).check(t, "old P2 resolution", pdWant{policy: pdResP2, stage: "CANCELLED", start: created, end: pdTP(at), pause: 22 * pdH, bpause: 10 * pdH, elapsed: 6 * pdH, remaining: 18 * pdH, pct: 25})
	// P0 Response (1h, 24x7): back-dated to creation, pause rebuilt (WOC Mon 12:00 -> Tue 10:00 = 22h).
	// Wall time to 16:00 Tuesday is 30h, 8h consumed: breached.
	e.rowNamed(pdAckP0).check(t, "new P0", pdWant{policy: pdAckP0, stage: "IN_PROGRESS", start: created, pause: 22 * pdH, bpause: 22 * pdH, elapsed: 8 * pdH, remaining: 0, pct: 800, breached: true})
	if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, at); err != nil {
		t.Fatal(err)
	}
	if got := len(e.allRows()); got != 3 {
		t.Errorf("a second revise left %d rows", got)
	}
}

// A revise that runs after the acknowledgement was stored but before the recalculate that
// completes the clock must not cancel the met RESPONSE clock (its start condition no longer
// holds on the current facts): it is kept by identity and completed.
func TestProductDiscussionTwoClockIntegration_ReviseKeepsTheClockOfAJustAcknowledgedIssue(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P1"), created)
	e.now = created
	e.register()
	e.comment(pdAt(6, 12, 0), "alice", "GITHUB", false) // stored, not yet recalculated
	e.now = pdAt(6, 13, 0)
	if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, e.now); err != nil {
		t.Fatal(err)
	}
	e.rowNamed(pdAckP1).check(t, "kept and completed", pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), elapsed: 2 * pdH, remaining: 6 * pdH, pct: 25})
	e.rowNamed(pdResP1).check(t, "resolution kept", pdWant{policy: pdResP1, stage: "IN_PROGRESS", start: created, elapsed: 3 * pdH, remaining: 21 * pdH, pct: 12.5})
}

// Cut-over: an OPEN discussion holding an open clock of a retired 0307 policy has it
// cancelled and gets the new clocks back-dated to creation, pauses rebuilt from history.
func TestProductDiscussionTwoClockIntegration_ConvergeMovesAnOpenDiscussionToTheNewScheme(t *testing.T) {
	setup := func(t *testing.T) *pdSLAEnv {
		e := newPDSLAEnv(t)
		created := pdAt(6, 10, 0)
		e.seed(pdP("P1"), created)
		e.openOldClock(pdOldP1, created)
		e.store(pdBoardEv("WAITING_ON_CS", pdAt(6, 11, 0)))
		e.store(pdBoardEv("WAITING_ON_PRODUCT_TEAM", pdAt(6, 13, 0)))
		e.setBoard("WAITING_ON_PRODUCT_TEAM")
		return e
	}
	created := pdAt(6, 10, 0)
	now := pdAt(6, 19, 0)

	t.Run("not yet acknowledged", func(t *testing.T) {
		e := setup(t)
		e.now = now
		productDiscussionEffects{sla: e.svc}.converge(e.ctx, pdSLAWorkItemID, now)
		if got := e.names(); !reflect.DeepEqual(got, []string{pdOldP1, pdAckP1, pdResP1}) {
			t.Fatalf("clocks = %v", got)
		}
		if old := e.rowNamed(pdOldP1); old.stage != "CANCELLED" || !timePtrEq(old.endOn, now) {
			t.Errorf("retired policy's clock = %+v", old)
		}
		// 9h wall, 2h of WOC: 7h consumed.
		e.rowNamed(pdAckP1).check(t, "acknowledgement", pdWant{policy: pdAckP1, stage: "IN_PROGRESS", start: created, pause: 2 * pdH, bpause: 2 * pdH, elapsed: 7 * pdH, remaining: 1 * pdH, pct: 87.5})
		e.rowNamed(pdResP1).check(t, "resolution", pdWant{policy: pdResP1, stage: "IN_PROGRESS", start: created, pause: 2 * pdH, bpause: 2 * pdH, elapsed: 7 * pdH, remaining: 17 * pdH, pct: 700.0 / 24})
		productDiscussionEffects{sla: e.svc}.converge(e.ctx, pdSLAWorkItemID, now) // idempotent
		if got := len(e.allRows()); got != 3 {
			t.Errorf("a second converge left %d rows", got)
		}
	})
	t.Run("already acknowledged at cut-over", func(t *testing.T) {
		e := setup(t)
		e.comment(pdAt(6, 12, 0), "alice", "GITHUB", false)
		e.now = now
		productDiscussionEffects{sla: e.svc}.converge(e.ctx, pdSLAWorkItemID, now)
		if got := e.names(); !reflect.DeepEqual(got, []string{pdOldP1, pdAckP1, pdResP1}) {
			t.Fatalf("clocks = %v", got)
		}
		// Acknowledged at 12:00: 2h wall, 1h of it in WOC.
		e.rowNamed(pdAckP1).check(t, "acknowledgement", pdWant{policy: pdAckP1, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), pause: 1 * pdH, bpause: 1 * pdH, elapsed: 1 * pdH, remaining: 7 * pdH, pct: 12.5})
	})
}

// Closed discussions keep their old results: no new clock is created for them, with or without
// a later GitHub comment, and the stored rows do not change at all.
func TestProductDiscussionTwoClockIntegration_ClosedDiscussionKeepsItsOldResult(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P1"), created)
	e.openOldClock(pdOldP1, created)
	e.store(pdBoardEv("RESOLVED", pdAt(6, 12, 0)))
	e.setBoard("RESOLVED")
	e.exec(`UPDATE sla SET stage = 'ACHIEVED', is_active = FALSE, end_on = $2, business_duration = INTERVAL '2 hours',
	        remaining_business_duration = INTERVAL '22 hours', business_elapsed_percentage = 8.33, has_breached = FALSE
	        WHERE work_item_id = $1::uuid`, pdSLAWorkItemID, pdAt(6, 12, 0))
	before := e.snapshot()
	if len(before) != 1 {
		t.Fatalf("setup: %d rows", len(before))
	}
	now := pdAt(20, 0, 0)
	e.now = now
	productDiscussionEffects{sla: e.svc}.converge(e.ctx, pdSLAWorkItemID, now)
	if got := e.snapshot(); !reflect.DeepEqual(got, before) {
		t.Fatalf("converge changed the closed discussion's rows:\n before %v\n after  %v", before, got)
	}
	e.comment(pdAt(7, 9, 0), "alice", "GITHUB", false)
	e.recalc(now)
	productDiscussionEffects{sla: e.svc}.converge(e.ctx, pdSLAWorkItemID, now)
	if got := e.snapshot(); !reflect.DeepEqual(got, before) {
		t.Fatalf("a comment and a recalculate changed the closed discussion's rows:\n before %v\n after  %v", before, got)
	}
	// A reopen is the one thing that starts new clocks (unchanged, P-45).
	e.mustDeliver(pdBoardEv("IN_PROGRESS", pdAt(21, 0, 0)))
	if got := len(e.allRows()); got < 2 {
		t.Errorf("a reopen registered no new clock: %v", e.names())
	}
}

var _ = fmt.Sprint

// A priority change on an already acknowledged, open discussion registers the new priority's
// RESPONSE clock back-dated and rebuilds it to ACHIEVED at the comment (the start condition is
// false once acknowledged, so the relevant-by-identity path creates it); it is the newest
// RESPONSE row.
func TestProductDiscussionTwoClockIntegration_PriorityChangeOnAnAcknowledgedDiscussion(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P2"), created)
	e.now = created
	e.register()
	e.comment(pdAt(6, 12, 0), "alice", "GITHUB", false) // 2h after creation: late for a 1h P0 response
	e.recalc(pdAt(6, 13, 0))
	e.rowNamed(pdAckP2).check(t, "acknowledged P2", pdWant{policy: pdAckP2, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), elapsed: 2 * pdH, remaining: 10 * pdH, pct: 100.0 / 6})

	e.exec(`UPDATE product_discussion SET priority = 'P0' WHERE id = $1::uuid`, pdSLAWorkItemID)
	e.now = pdAt(6, 14, 0)
	if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, e.now); err != nil {
		t.Fatal(err)
	}
	if got := e.names(); !reflect.DeepEqual(got, []string{pdAckP0, pdAckP2, pdResP2}) {
		t.Fatalf("clocks = %v", got)
	}
	e.rowNamed(pdAckP0).check(t, "P0 response", pdWant{policy: pdAckP0, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), elapsed: 2 * pdH, remaining: 0, pct: 200, breached: true})
	e.rowNamed(pdResP2).check(t, "P2 resolution cancelled", pdWant{policy: pdResP2, stage: "CANCELLED", start: created, end: pdTP(pdAt(6, 14, 0)), elapsed: 4 * pdH, remaining: 20 * pdH, pct: 100.0 / 6}) // 15:30-19:30 IST
	var newest string
	if err := e.pool.QueryRow(e.ctx, `SELECT sp.name FROM sla s JOIN sla_policy sp ON sp.id = s.sla_policy_id
		WHERE s.work_item_id = $1::uuid AND sp.target = 'RESPONSE' ORDER BY s.created_on DESC, s.id DESC LIMIT 1`, pdSLAWorkItemID).Scan(&newest); err != nil || newest != pdAckP0 {
		t.Errorf("newest RESPONSE row = %q (%v)", newest, err)
	}
}

// pdReadPick is the row the product-discussion clock read serves for target: the open one, else
// the newest by created_on, id, among the non-cancelled rows with a start.
func (e *pdSLAEnv) pdReadPick(target string) (name, stage string, end *time.Time) {
	e.t.Helper()
	err := e.pool.QueryRow(e.ctx, `SELECT sp.name, s.stage::TEXT, s.end_on FROM sla s JOIN sla_policy sp ON sp.id = s.sla_policy_id
		WHERE s.work_item_id = $1::uuid AND sp.applies_to = 'PRODUCT_DISCUSSION' AND sp.target = $2
		  AND s.start_on IS NOT NULL AND s.stage <> 'CANCELLED'
		ORDER BY (s.end_on IS NULL) DESC, s.created_on DESC, s.id DESC LIMIT 1`, pdSLAWorkItemID, target).Scan(&name, &stage, &end)
	if err != nil && err.Error() != "no rows in result set" {
		e.t.Fatal(err)
	}
	return name, stage, end
}

func (e *pdSLAEnv) stagesOf(name string) []string {
	e.t.Helper()
	rs, err := e.pool.Query(e.ctx, `SELECT s.stage::TEXT FROM sla s JOIN sla_policy sp ON sp.id = s.sla_policy_id
		WHERE s.work_item_id = $1::uuid AND sp.name = $2 ORDER BY s.created_on, s.id`, pdSLAWorkItemID, name)
	if err != nil {
		e.t.Fatal(err)
	}
	defer rs.Close()
	var out []string
	for rs.Next() {
		var st string
		if err := rs.Scan(&st); err != nil {
			e.t.Fatal(err)
		}
		out = append(out, st)
	}
	return out
}

// F-010: an acknowledged discussion that loses its priority has no SLA: the finished response
// clock of the old priority is retired, not served.
func TestProductDiscussionTwoClockIntegration_PriorityRemovedDropsFinishedResponse(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P2"), created)
	e.now = created
	e.register()
	e.comment(pdAt(6, 12, 0), "alice", "GITHUB", false)
	e.recalc(pdAt(6, 13, 0))
	e.rowNamed(pdAckP2).check(t, "acknowledged P2", pdWant{policy: pdAckP2, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), elapsed: 2 * pdH, remaining: 10 * pdH, pct: 100.0 / 6})

	e.exec(`UPDATE product_discussion SET priority = NULL WHERE id = $1::uuid`, pdSLAWorkItemID)
	e.now = pdAt(6, 14, 0)
	if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, e.now); err != nil {
		t.Fatal(err)
	}
	for _, r := range e.allRows() {
		if r.stage != "CANCELLED" {
			t.Errorf("row %q is %s after the priority was removed, want CANCELLED", r.policy, r.stage)
		}
	}
	if name, stage, _ := e.pdReadPick("RESPONSE"); name != "" {
		t.Errorf("the read still serves %q (%s)", name, stage)
	}
}

// F-010 scenario (c): P2 -> P1 -> P2 on an acknowledged discussion ends with the P2
// acknowledgement as the served row, and a repeated revise adds no rows.
func TestProductDiscussionTwoClockIntegration_PriorityRoundTripOnAnAcknowledgedDiscussion(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P2"), created)
	e.now = created
	e.register()
	commentAt := pdAt(6, 12, 0)
	e.comment(commentAt, "alice", "GITHUB", false)
	e.recalc(pdAt(6, 13, 0))

	revise := func(priority string, at time.Time) {
		t.Helper()
		e.exec(`UPDATE product_discussion SET priority = $2 WHERE id = $1::uuid`, pdSLAWorkItemID, priority)
		e.now = at
		if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, at); err != nil {
			t.Fatal(err)
		}
	}
	revise("P1", pdAt(6, 14, 0))
	revise("P2", pdAt(6, 15, 0))

	name, stage, end := e.pdReadPick("RESPONSE")
	if name != pdAckP2 || stage != "ACHIEVED" || end == nil || !end.Equal(commentAt) {
		t.Errorf("served response row = %q %s %v, want the P2 acknowledgement ACHIEVED at the comment", name, stage, end)
	}
	if got := e.stagesOf(pdAckP1); !reflect.DeepEqual(got, []string{"CANCELLED"}) {
		t.Errorf("P1 acknowledgement stages = %v, want [CANCELLED]", got)
	}
	n := len(e.allRows())
	revise("P2", pdAt(6, 16, 0))
	if got := len(e.allRows()); got != n {
		t.Errorf("a repeated revise changed the row count %d -> %d", n, got)
	}
}

// A finished clock whose policy was deactivated and replaced by an active policy for the SAME
// priority and kind keeps its result on a revise (the daily reconcile included): only a change
// of priority retires a finished clock.
func TestProductDiscussionTwoClockIntegration_RetireKeepsAFinishedClockOfAReplacedPolicy(t *testing.T) {
	e := newPDSLAEnv(t)
	created := pdAt(6, 10, 0)
	e.seed(pdP("P2"), created)
	e.now = created
	e.register()
	e.comment(pdAt(6, 12, 0), "alice", "GITHUB", false)
	e.recalc(pdAt(6, 13, 0))
	e.rowNamed(pdAckP2).check(t, "acknowledged P2", pdWant{policy: pdAckP2, stage: "ACHIEVED", start: created, end: pdTP(pdAt(6, 12, 0)), elapsed: 2 * pdH, remaining: 10 * pdH, pct: 100.0 / 6})

	const replacement = "Product Discussion P2 Acknowledgement (replacement)"
	t.Cleanup(func() {
		// Registered after the env's own cleanup, so it runs first: drop the rows that reference
		// the replacement, then the replacement, then reactivate the original policy.
		e.cleanup()
		_, _ = e.pool.Exec(e.ctx, `DELETE FROM sla_policy WHERE applies_to = 'PRODUCT_DISCUSSION' AND name = $1`, replacement)
		_, _ = e.pool.Exec(e.ctx, `UPDATE sla_policy SET is_active = TRUE WHERE applies_to = 'PRODUCT_DISCUSSION' AND name = $1`, pdAckP2)
	})
	e.exec(`INSERT INTO sla_policy (id, created_on, updated_on, created_by, updated_by, name, is_active, target, duration,
	            schedule, retroactive, when_to_cancel, when_to_resume, start_condition, stop_condition, pause_condition, source, applies_to)
	        SELECT gen_random_uuid(), NOW(), NOW(), 'test', 'test', $2, TRUE, target, duration, schedule, retroactive,
	               when_to_cancel, when_to_resume, start_condition, stop_condition, pause_condition, source, applies_to
	          FROM sla_policy WHERE applies_to = 'PRODUCT_DISCUSSION' AND name = $1`, pdAckP2, replacement)
	e.exec(`UPDATE sla_policy SET is_active = FALSE WHERE applies_to = 'PRODUCT_DISCUSSION' AND name = $1`, pdAckP2)

	e.now = pdAt(6, 14, 0)
	if err := e.svc.ReviseWorkItemClocks(e.ctx, pdSLAWorkItemID, e.now); err != nil {
		t.Fatal(err)
	}
	if got := e.stagesOf(pdAckP2); !reflect.DeepEqual(got, []string{"ACHIEVED"}) {
		t.Errorf("finished clock of the replaced policy has stages %v, want [ACHIEVED]", got)
	}
}
