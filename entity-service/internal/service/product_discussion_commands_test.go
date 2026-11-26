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

	"github.com/wso2-open-operations/cs-tools/entity-service/internal/engineeringentity"
)

// stateEngineering records the issue-state calls and answers with state.
type stateEngineering struct {
	ProductDiscussionCommandEngineering
	closes, reopens int
	state           string
}

func (s *stateEngineering) CloseIssue(context.Context, string, string, string, int, string) (engineeringentity.IssueState, error) {
	s.closes++
	return engineeringentity.IssueState{State: s.state}, nil
}

func (s *stateEngineering) ReopenIssue(context.Context, string, string, string, int) (engineeringentity.IssueState, error) {
	s.reopens++
	return engineeringentity.IssueState{State: s.state}, nil
}

func TestSetState_DispatchesOnThePayloadState(t *testing.T) {
	for name, tc := range map[string]struct {
		payload         string
		answer          string
		closes, reopens int
		delivered       bool
		retryable       bool
		fail            string
	}{
		"open":                  {payload: `{"state":"open","stateReason":"reopened"}`, answer: "open", reopens: 1, delivered: true},
		"open, empty answer":    {payload: `{"state":"OPEN"}`, answer: "", reopens: 1, delivered: true},
		"open, still closed":    {payload: `{"state":"open"}`, answer: "closed", reopens: 1, retryable: true},
		"closed":                {payload: `{"state":"closed","stateReason":"completed"}`, answer: "closed", closes: 1, delivered: true},
		"empty object is close": {payload: `{}`, answer: "closed", closes: 1, delivered: true},
		"no payload is close":   {payload: ``, answer: "closed", closes: 1, delivered: true},
		"close, still open":     {payload: `{"state":"closed"}`, answer: "open", closes: 1, retryable: true},
		"unknown state":         {payload: `{"state":"merged"}`, fail: reasonUnknownState},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFakeCommandRepo()
			f.link.GitHubState = "CLOSED"
			eng := &stateEngineering{state: tc.answer}
			w := NewProductDiscussionCommandWorker(f, eng, time.Second)
			cmd := f.add("SET_STATE", "PENDING", "")
			cmd.Payload = []byte(tc.payload)
			out := w.setState(context.Background(), *cmd, &attemptState{})
			if eng.closes != tc.closes || eng.reopens != tc.reopens {
				t.Errorf("calls: closes=%d reopens=%d, want %d/%d", eng.closes, eng.reopens, tc.closes, tc.reopens)
			}
			if out.delivered != tc.delivered || out.fail != tc.fail {
				t.Errorf("outcome = %+v", out)
			}
			_, isRetryable := out.err.(*retryableError)
			if isRetryable != tc.retryable {
				t.Errorf("retryable = %v, outcome %+v", isRetryable, out)
			}
		})
	}
}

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
