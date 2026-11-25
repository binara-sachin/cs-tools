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


import type { CsmCaseComment } from "@features/csm-cases/types/csmCases";
import type {
  ProductDiscussionComment,
  ProductDiscussionDetail,
  ProductDiscussionStatusEvent,
} from "@features/csm-cases/types/productWorkItems";
import { hasText } from "@features/csm-cases/utils/productDiscussionInfo";

/**
 * Maps a discussion comment onto the case comment shape so it renders through
 * `CsmCaseCommentBubble`. The body is untrusted GitHub Markdown (`bodyFormat:
 * "markdown"`). Both origins use the "wso2_engineer" role; a GitHub author is
 * marked with a "GitHub" badge by the caller, never as customer/system/chatbot.
 */
export function discussionCommentToCaseComment(
  c: ProductDiscussionComment,
  opts: { workItemId: string; authorName: string },
): CsmCaseComment {
  return {
    id: c.id,
    caseId: opts.workItemId,
    authorName: opts.authorName,
    authorEmail: c.author.includes("@") ? c.author : undefined,
    authorRole: "wso2_engineer",
    bodyHtml: c.body,
    createdAt: c.createdOn,
    bodyFormat: "markdown",
    isEdited: !!c.lastEditedOn,
    lastEditedOn: c.lastEditedOn ?? undefined,
  };
}

/**
 * Display-only: a footer line of one of the seven known labels whose value is
 * exactly "undefined" shows an em dash instead. The backend writes a blank value
 * as "undefined" on purpose (issueInfoBlankValue, entity-service
 * product_discussion_github_body.go); we never change what is stored or sent,
 * only what is shown.
 */
export function displayIssueInfoFooter(markdown: string): string {
  return markdown.replace(
    /^(Product|Update level|WSO2 case id|Case number|Public Git Issue|ABT Team|Opened by) : undefined[ \t]*(\r?)$/gm,
    "$1 : —$2",
  );
}

/** The issue description as a synthetic Markdown comment (a timeline entry); null when it has no text. */
export function descriptionToCaseComment(
  item: ProductDiscussionDetail,
  authorName: string,
): CsmCaseComment | null {
  if (!hasText(item.description)) return null;
  return {
    id: `description-${item.id}`,
    caseId: item.id,
    authorName,
    authorRole: "wso2_engineer",
    bodyHtml: displayIssueInfoFooter(item.description),
    createdAt: item.createdOn ?? "",
    synthetic: true,
    bodyFormat: "markdown",
  };
}

export type DiscussionTimelineEntry =
  | { kind: "comment"; at: number; comment: ProductDiscussionComment }
  | { kind: "status"; at: number; event: ProductDiscussionStatusEvent }
  | { kind: "description"; at: number };

function toEpoch(iso: string | null | undefined): number {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? 0 : t;
}

function entryId(e: DiscussionTimelineEntry): string {
  if (e.kind === "description") return "description";
  return e.kind === "comment" ? e.comment.id : e.event.id;
}

const KIND_RANK: Record<DiscussionTimelineEntry["kind"], number> = { description: 0, status: 1, comment: 2 };

/** Oldest-first order: by time, then description, status, comment, then id. */
function compareOldest(a: DiscussionTimelineEntry, b: DiscussionTimelineEntry): number {
  if (a.at !== b.at) return a.at - b.at;
  if (a.kind !== b.kind) return KIND_RANK[a.kind] - KIND_RANK[b.kind];
  const ia = entryId(a);
  const ib = entryId(b);
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/** Merges the description (only when `opts.descriptionAt` is given), comments and status events into one time-ordered list. Newest-first is the exact reverse of oldest-first. */
export function buildDiscussionTimeline(
  conversation: ProductDiscussionComment[] | undefined,
  statusHistory: ProductDiscussionStatusEvent[] | undefined,
  order: "newest" | "oldest",
  opts?: { descriptionAt?: string | null },
): DiscussionTimelineEntry[] {
  const entries: DiscussionTimelineEntry[] = [
    ...(conversation ?? []).map(
      (comment): DiscussionTimelineEntry => ({ kind: "comment", at: toEpoch(comment.createdOn), comment }),
    ),
    ...(statusHistory ?? []).map(
      (event): DiscussionTimelineEntry => ({ kind: "status", at: toEpoch(event.occurredOn), event }),
    ),
  ];
  if (opts?.descriptionAt !== undefined) {
    entries.push({ kind: "description", at: toEpoch(opts.descriptionAt) });
  }
  entries.sort(compareOldest);
  return order === "newest" ? entries.reverse() : entries;
}
