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
// KIND, either express or implied. See the License for the
// specific language governing permissions and limitations
// under the License.

package repository

import (
	"context"
	"testing"
	"time"
)

// TestRewriteClockSkipsCancelledRow: a rebuild that read a clock as IN_PROGRESS just before a
// concurrent cancel committed must not resurrect it. Skipped without ENTITY_TEST_DATABASE_URL.
func TestRewriteClockSkipsCancelledRow(t *testing.T) {
	e := pdsSeed(t, "OPEN", pdsStr("OPEN"))
	q := pdQueries{db: e.pool, workItemID: e.wi}
	var policy SLAPolicyRef
	var secs float64
	if err := e.pool.QueryRow(e.ctx, `SELECT id::TEXT, name, EXTRACT(EPOCH FROM duration)::float8, COALESCE(schedule, '')
		FROM sla_policy WHERE applies_to = 'PRODUCT_DISCUSSION' AND is_active ORDER BY name LIMIT 1`).Scan(&policy.ID, &policy.Name, &secs, &policy.Schedule); err != nil {
		t.Fatal(err)
	}
	policy.Duration = time.Duration(secs) * time.Second
	// Registered after pdsSeed's cleanup, so it runs first: the sla row references the work item.
	t.Cleanup(func() {
		_, _ = e.pool.Exec(context.Background(), `DELETE FROM sla WHERE work_item_id = $1::uuid`, e.wi)
	})
	start := time.Now().UTC().Add(-3 * time.Hour).Truncate(time.Second)
	if ok, err := q.RegisterClock(e.ctx, policy, start); err != nil || !ok {
		t.Fatalf("register: %v %v", ok, err)
	}
	var id string
	cancelledAt := start.Add(time.Hour)
	if err := e.pool.QueryRow(e.ctx, `UPDATE sla SET stage = 'CANCELLED'::sla_stage_enum, is_active = FALSE, end_on = $2
		WHERE work_item_id = $1::uuid RETURNING id::TEXT`, e.wi, cancelledAt).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if err := q.RewriteClock(e.ctx, id, ProductDiscussionClockState{StartOn: start, Stage: "IN_PROGRESS"}); err != nil {
		t.Fatalf("rewrite of a cancelled row: %v", err)
	}
	var stage string
	var active bool
	var end *time.Time
	if err := e.pool.QueryRow(e.ctx, `SELECT stage::TEXT, is_active, end_on FROM sla WHERE id = $1::uuid`, id).Scan(&stage, &active, &end); err != nil {
		t.Fatal(err)
	}
	if stage != "CANCELLED" || active || end == nil || !end.Equal(cancelledAt) {
		t.Errorf("row = %s active=%v end=%v, want CANCELLED, inactive, end %v", stage, active, end, cancelledAt)
	}
	if err := q.RewriteClock(e.ctx, "00000000-0000-0000-0000-000000000000", ProductDiscussionClockState{StartOn: start, Stage: "IN_PROGRESS"}); err == nil {
		t.Error("rewrite of a missing row returned no error")
	}
}
