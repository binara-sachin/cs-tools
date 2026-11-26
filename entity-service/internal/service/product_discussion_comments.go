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
	"strings"
	"time"

	"github.com/wso2-open-operations/cs-tools/entity-service/internal/engineeringentity"
	"github.com/wso2-open-operations/cs-tools/entity-service/internal/repository"
)

// githubCommentInput maps one GitHub issue comment the way every path stores it:
// the author is the comment's own login, falling back to editor (the webhook's
// sender); created/updated are GitHub's times.
func githubCommentInput(workItemID string, id int64, author, editor, body string, createdOn, updatedOn *time.Time) repository.GitHubCommentInput {
	if author == "" {
		author = editor
	}
	in := repository.GitHubCommentInput{
		WorkItemID: workItemID, GitHubCommentID: id, Author: author, Body: body,
		UpdatedOn: updatedOn, Editor: editor,
	}
	if createdOn != nil {
		in.CreatedOn = *createdOn
	}
	return in
}

// githubCommentFromClient maps a comment read through the engineering entity.
func githubCommentFromClient(workItemID string, c engineeringentity.IssueComment) repository.GitHubCommentInput {
	author := ""
	if c.AuthorLogin != nil {
		author = *c.AuthorLogin
	}
	return githubCommentInput(workItemID, c.ID, author, "", c.Body, parseRFC3339(c.CreatedAt), parseRFC3339(c.UpdatedAt))
}

// isBotLogin reports whether login is one of the portal's own accounts (bots from botLoginSet).
func isBotLogin(bots map[string]bool, login string) bool {
	return bots[strings.ToLower(strings.TrimSpace(login))]
}
