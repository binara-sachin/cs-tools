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


import { describe, expect, it } from "vitest";
import type {
  ProductDiscussionComment,
  ProductDiscussionDetail,
  ProductDiscussionStatusEvent,
} from "@features/csm-cases/types/productWorkItems";
import {
  buildDiscussionTimeline,
  descriptionToCaseComment,
  discussionCommentToCaseComment,
} from "@features/csm-cases/utils/productDiscussionTimeline";

const comment = (id: string, createdOn: string, extra: Partial<ProductDiscussionComment> = {}): ProductDiscussionComment => ({
  id,
  author: "octocat",
  body: "hi",
  createdOn,
  ...extra,
});
const status = (id: string, occurredOn: string): ProductDiscussionStatusEvent => ({
  id,
  toStatus: "IN_PROGRESS",
  occurredOn,
  source: "WEBHOOK",
});

const ids = (list: ReturnType<typeof buildDiscussionTimeline>): string[] =>
  list.map((e) => (e.kind === "comment" ? e.comment.id : e.event.id));

describe("buildDiscussionTimeline", () => {
  const comments = [comment("c1", "2026-01-01T10:00:00Z"), comment("c2", "2026-01-01T12:00:00Z")];
  const events = [status("s1", "2026-01-01T11:00:00Z"), status("s2", "2026-01-01T13:00:00Z")];

  it("interleaves by time, oldest first", () => {
    expect(ids(buildDiscussionTimeline(comments, events, "oldest"))).toEqual(["c1", "s1", "c2", "s2"]);
  });

  it("interleaves by time, newest first", () => {
    expect(ids(buildDiscussionTimeline(comments, events, "newest"))).toEqual(["s2", "c2", "s1", "c1"]);
  });

  it("breaks ties deterministically and newest is the exact reverse of oldest", () => {
    const t = "2026-01-01T10:00:00Z";
    const cs = [comment("b", t), comment("a", t)];
    const ss = [status("z", t)];
    const oldest = ids(buildDiscussionTimeline(cs, ss, "oldest"));
    expect(oldest).toEqual(["z", "a", "b"]);
    expect(ids(buildDiscussionTimeline([...cs].reverse(), ss, "oldest"))).toEqual(oldest);
    expect(ids(buildDiscussionTimeline(cs, ss, "newest"))).toEqual([...oldest].reverse());
  });

  it("treats an unparsable time as 0 and handles absent lists", () => {
    expect(ids(buildDiscussionTimeline([comment("c1", "nope"), comment("c2", "2026-01-01T00:00:00Z")], undefined, "oldest"))).toEqual(["c1", "c2"]);
    expect(buildDiscussionTimeline(undefined, undefined, "newest")).toEqual([]);
  });
});

describe("discussionCommentToCaseComment", () => {
  it("maps a GitHub comment", () => {
    const out = discussionCommentToCaseComment(
      comment("c1", "2026-01-01T10:00:00Z", { lastEditedOn: "2026-01-02T00:00:00Z" }),
      { workItemId: "wi-1", authorName: "octocat" },
    );
    expect(out).toMatchObject({
      id: "c1",
      caseId: "wi-1",
      authorName: "octocat",
      authorRole: "wso2_engineer",
      bodyHtml: "hi",
      bodyFormat: "markdown",
      isEdited: true,
      lastEditedOn: "2026-01-02T00:00:00Z",
    });
    expect(out.authorEmail).toBeUndefined();
  });

  it("keeps an email author and marks unedited", () => {
    const out = discussionCommentToCaseComment(comment("c1", "x", { author: "a@b.com", lastEditedOn: null }), {
      workItemId: "wi-1",
      authorName: "A B",
    });
    expect(out.authorEmail).toBe("a@b.com");
    expect(out.isEdited).toBe(false);
    expect(out.lastEditedOn).toBeUndefined();
  });
});

describe("descriptionToCaseComment", () => {
  const item: ProductDiscussionDetail = {
    id: "wi-1",
    number: "PD1",
    title: "t",
    github: { owner: "o", repository: "r", issueNumber: 1, state: "OPEN" },
    linkState: "ACTIVE",
    createdOn: "2026-01-01T00:00:00Z",
    description: "## Hi",
  };

  it("is null without text", () => {
    expect(descriptionToCaseComment({ ...item, description: "  " }, "x")).toBeNull();
    expect(descriptionToCaseComment({ ...item, description: null }, "x")).toBeNull();
  });

  it("builds a synthetic markdown entry", () => {
    expect(descriptionToCaseComment(item, "octocat")).toMatchObject({
      id: "description-wi-1",
      synthetic: true,
      bodyFormat: "markdown",
      authorRole: "wso2_engineer",
      createdAt: "2026-01-01T00:00:00Z",
      bodyHtml: "## Hi",
      authorName: "octocat",
    });
  });
});
