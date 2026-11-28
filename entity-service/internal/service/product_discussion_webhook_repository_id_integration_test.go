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
	"testing"
)

// The repository id a webhook delivery carries is stored on the linked issue (in the
// write's own transaction), kept when a later delivery carries none, and replaced
// when it carries another.
func TestProductDiscussionWebhookIntegration_LearnsTheRepositoryID(t *testing.T) {
	e := pwhSeed(t)
	svc := e.front(e.old)
	repoID := func() *int64 {
		t.Helper()
		var id *int64
		if err := e.pool.QueryRow(e.ctx, `SELECT repository_id FROM github_issue_link WHERE work_item_id = $1::uuid`, e.wi1).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	// Delivery ids start with "pwh-": the seeding's cleanup removes their claims.
	setRepoID := func(d pwhDelivery, deliveryID string, id any) pwhDelivery {
		return d.mutate(t, deliveryID, func(m map[string]any) {
			repo, _ := m["repository"].(map[string]any)
			if id == nil {
				delete(repo, "id")
			} else {
				repo["id"] = id
			}
		})
	}
	if repoID() != nil {
		t.Fatal("a fresh link must have no repository id")
	}
	d := setRepoID(pwhFixture(t, "02"), "pwh-repoid-1", 1460909058)
	e.ok(svc, d)
	if !e.claimed(d.ID) {
		t.Fatal("the delivery wrote nothing: the check is meaningless")
	}
	if got := repoID(); got == nil || *got != 1460909058 {
		t.Fatalf("repository id = %v, want 1460909058", got)
	}
	// A delivery with no repository id leaves it alone.
	d = setRepoID(pwhFixture(t, "03"), "pwh-repoid-2", nil)
	e.ok(svc, d)
	if !e.claimed(d.ID) {
		t.Fatal("the delivery wrote nothing: the check is meaningless")
	}
	if got := repoID(); got == nil || *got != 1460909058 {
		t.Fatalf("repository id after a delivery without one = %v", got)
	}
	// A different id (the repository was recreated) replaces it.
	d = setRepoID(pwhFixture(t, "03"), "pwh-repoid-3", 5550001)
	e.ok(svc, d)
	if got := repoID(); got == nil || *got != 5550001 {
		t.Fatalf("repository id after another = %v, want 5550001", got)
	}
}
