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
	"testing"
	"time"
)

func TestRecordBoardStatus_SkipsMoveAlreadyRecordedFromTimeline(t *testing.T) {
	t0 := time.Now().UTC().Add(-48 * time.Hour).Truncate(time.Second)
	e := pdsSeed(t, "OPEN", pdsStr("OPEN"))
	// The move was recorded from the board's history, keyed by the timeline node id.
	e.event("IN_PROGRESS", "In Progress", StatusSourceReconcile, "timeline-node-"+e.wi, t0)

	for i, at := range []time.Time{t0, t0.Add(-time.Second)} {
		out, err := e.sync.RecordBoardStatus(e.ctx, BoardStatusParams{
			WorkItemID: e.wi, ProjectNumber: 1, ItemID: "item", RawStatus: "In Progress",
			DedupeKey: "pds-delivery-" + string(rune('a'+i)), Source: StatusSourceWebhook, Actor: "x", OccurredAt: at,
		})
		if err != nil {
			t.Fatal(err)
		}
		if out.Inserted || out.Applied || out.Adopted {
			t.Errorf("move at %s: outcome = %+v, want nothing written", at, out)
		}
		if n := len(e.events("")); n != 1 {
			t.Errorf("move at %s: %d status events, want 1", at, n)
		}
	}
}
