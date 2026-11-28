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

package repository

import (
	"context"
	"fmt"
)

// productWebhookRedeliveryLockKey is the session advisory lock one webhook
// redelivery call holds, so two calls never run at once.
const productWebhookRedeliveryLockKey int64 = 0x7064_7264_0000_0001

// ProductWebhookRedeliveryRepository is what the webhook redelivery needs from the
// database: the product repositories it may touch, and its call lock.
type ProductWebhookRedeliveryRepository interface {
	// KnownRepositoryIDs returns the GitHub repository ids learned on product
	// discussion links.
	KnownRepositoryIDs(ctx context.Context) (map[int64]bool, error)
	// TryRedeliveryLock takes the session advisory lock; ok is false when another
	// call holds it. release must be called once when ok is true.
	TryRedeliveryLock(ctx context.Context) (release func(), ok bool, err error)
}

type productWebhookRedeliveryRepo struct {
	db *Scoped
}

// NewProductWebhookRedeliveryRepository returns the Postgres implementation.
func NewProductWebhookRedeliveryRepository(db *Scoped) ProductWebhookRedeliveryRepository {
	return &productWebhookRedeliveryRepo{db: db}
}

// KnownRepositoryIDs implements ProductWebhookRedeliveryRepository.
func (r *productWebhookRedeliveryRepo) KnownRepositoryIDs(ctx context.Context) (map[int64]bool, error) {
	ctx = WithSystemIdentity(ctx)
	rows, err := r.db.Query(ctx, `SELECT DISTINCT repository_id FROM github_issue_link WHERE repository_id IS NOT NULL`)
	if err != nil {
		return nil, fmt.Errorf("list known repository ids: %w", err)
	}
	defer rows.Close()
	out := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scan repository id: %w", err)
		}
		out[id] = true
	}
	return out, rows.Err()
}

// TryRedeliveryLock implements ProductWebhookRedeliveryRepository.
func (r *productWebhookRedeliveryRepo) TryRedeliveryLock(ctx context.Context) (release func(), ok bool, err error) {
	return r.db.TryAdvisoryLock(ctx, productWebhookRedeliveryLockKey)
}
