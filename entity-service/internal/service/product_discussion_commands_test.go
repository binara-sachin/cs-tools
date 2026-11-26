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

package service

import (
	"context"
	"testing"
	"time"
)

// countingEngineering fails the test if the worker calls out.
type countingEngineering struct {
	ProductDiscussionCommandEngineering
	updates int
}

func (c *countingEngineering) UpdateProjectItemStatus(context.Context, string, int, int64, int64, string) error {
	c.updates++
	return nil
}

// F-041: a retry whose earlier attempt already moved the card (the webhook has since stored the
// new board status) is delivered, not cancelled as "left WOC".
func TestSetBoardStatus_RetryAfterAmbiguousSuccessRecordsDelivered(t *testing.T) {
	f := newFakeCommandRepo()
	moved := "WAITING_ON_PRODUCT_TEAM"
	f.link.BoardStatus = &moved
	eng := &countingEngineering{}
	w := NewProductDiscussionCommandWorker(f, eng, time.Second)
	cmd := f.add("SET_BOARD_STATUS", "PENDING", "")
	cmd.DeliveryAttempted, cmd.Attempts = true, 1

	out := w.setBoardStatus(context.Background(), *cmd, &attemptState{attempts: cmd.Attempts})
	if !out.delivered || out.cancel != "" {
		t.Fatalf("outcome = %+v, want delivered", out)
	}
	if eng.updates != 0 || len(f.beginLeases) != 0 {
		t.Errorf("the retry called out again: updates=%d begins=%d", eng.updates, len(f.beginLeases))
	}

	// No recorded attempt: someone else moved the issue, the command is cancelled.
	cmd.DeliveryAttempted = false
	if out := w.setBoardStatus(context.Background(), *cmd, &attemptState{}); out.cancel != reasonLeftWOC || out.delivered {
		t.Errorf("without an attempt: outcome = %+v, want cancel %q", out, reasonLeftWOC)
	}
	// An attempt, but the issue sits on another status than the command's target.
	other := "IN_PROGRESS"
	f.link.BoardStatus = &other
	cmd.DeliveryAttempted = true
	if out := w.setBoardStatus(context.Background(), *cmd, &attemptState{attempts: 1}); out.cancel != reasonLeftWOC || out.delivered {
		t.Errorf("another status: outcome = %+v, want cancel %q", out, reasonLeftWOC)
	}
}

// F-009: the claimed lease from ClaimDue is what BeginAttempt is asked to match.
func TestProductDiscussionCommands_BeginPassesTheClaimedLease(t *testing.T) {
	f := newFakeCommandRepo()
	w := NewProductDiscussionCommandWorker(f, &countingEngineering{}, time.Second)
	cmd := f.add("SET_BOARD_STATUS", "PENDING", "")
	cmd.NextAttemptOn = time.Date(2026, 5, 1, 10, 0, 0, 123000, time.UTC)
	if _, proceed := w.begin(context.Background(), *cmd, &attemptState{}); !proceed {
		t.Fatal("begin refused")
	}
	if len(f.beginLeases) != 1 || !f.beginLeases[0].Equal(cmd.NextAttemptOn) {
		t.Errorf("BeginAttempt leases = %v, want [%v]", f.beginLeases, cmd.NextAttemptOn)
	}
}
