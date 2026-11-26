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


import { Box, Card, Chip, Typography } from "@wso2/oxygen-ui";
import { Activity, ArrowDown, ArrowUp } from "@wso2/oxygen-ui-icons-react";
import { useState, type JSX, type ReactNode } from "react";
import RefreshButton from "@components/RefreshButton";
import RelativeTime from "@components/RelativeTime";
import { useGetUserById } from "@features/csm-users/api/useGetUserById";
import { useResolvedUserId } from "@features/csm-users/api/useResolvedUserId";
import ImageFullscreenModal from "@features/csm-cases/components/ImageFullscreenModal";
import CsmCaseCommentBubble from "@features/csm-cases/components/CsmCaseCommentBubble";
import type {
  ProductDiscussionComment,
  ProductDiscussionDetail,
  ProductDiscussionStatusEvent,
} from "@features/csm-cases/types/productWorkItems";
import { creatorOf, hasText } from "@features/csm-cases/utils/productDiscussionInfo";
import {
  buildDiscussionTimeline,
  descriptionToCaseComment,
  discussionCommentToCaseComment,
} from "@features/csm-cases/utils/productDiscussionTimeline";
import {
  productHistorySourceLabel,
  productHistoryStatusLabel,
} from "@features/csm-cases/utils/productWorkItems";

/** The resolved display name of a portal author given as an email, else `raw`. */
function useResolvedPersonName(raw: string | null | undefined): string | null {
  const email = typeof raw === "string" && raw.includes("@") ? raw : undefined;
  const userId = useResolvedUserId(email);
  const { data: user } = useGetUserById(userId);
  const name = user?.name?.trim();
  if (email && name) return name;
  return raw ?? null;
}

/**
 * Name shown for a discussion comment's author: the GitHub login for a GitHub
 * comment; for a portal comment whose author is an email, that user's full
 * name when it can be resolved, else the author as stored.
 */
// eslint-disable-next-line react-refresh/only-export-components -- hook/helper colocated with the timeline components it serves (fast-refresh DX only)
export function useDiscussionAuthorName(c: ProductDiscussionComment): string {
  const isGitHub = c.origin === "GITHUB";
  const resolved = useResolvedPersonName(isGitHub ? undefined : c.author);
  if (isGitHub) return c.authorLogin ?? c.author;
  return resolved ?? c.author;
}

/** Entries in the timeline: comments, status changes and the description (when it has text). */
// eslint-disable-next-line react-refresh/only-export-components -- hook/helper colocated with the timeline components it serves (fast-refresh DX only)
export function discussionTimelineCount(item: ProductDiscussionDetail): number {
  return (
    (item.conversation?.length ?? 0) + (item.statusHistory?.length ?? 0) + (hasText(item.description) ? 1 : 0)
  );
}

/** The issue description as a timeline entry, rendered as sanitized Markdown in a comment bubble. */
function DiscussionDescriptionEntry({
  item,
  onImageClick,
}: {
  item: ProductDiscussionDetail;
  onImageClick: (src: string, alt?: string) => void;
}): JSX.Element | null {
  const resolved = useResolvedPersonName(creatorOf(item));
  const comment = descriptionToCaseComment(item, resolved ?? "Discussion description");
  if (!comment) return null;
  return (
    <CsmCaseCommentBubble
      comment={comment}
      badge={<Chip size="small" variant="outlined" label="Discussion description" />}
      bodyStyle="github-markdown"
      githubAssets={{ workItemId: item.id }}
      onImageClick={onImageClick}
    />
  );
}

function DiscussionCommentEntry({
  comment,
  workItemId,
  footer,
  onImageClick,
}: {
  comment: ProductDiscussionComment;
  workItemId: string;
  footer?: ReactNode;
  onImageClick: (src: string, alt?: string) => void;
}): JSX.Element {
  const authorName = useDiscussionAuthorName(comment);
  return (
    <CsmCaseCommentBubble
      comment={discussionCommentToCaseComment(comment, { workItemId, authorName })}
      badge={
        comment.origin === "GITHUB" ? <Chip size="small" variant="outlined" label="GitHub" /> : undefined
      }
      footer={footer}
      bodyStyle="github-markdown"
      githubAssets={{ workItemId }}
      onImageClick={onImageClick}
    />
  );
}

function DiscussionStatusRow({ event }: { event: ProductDiscussionStatusEvent }): JSX.Element {
  const to = productHistoryStatusLabel(event.toStatus);
  const status = event.fromStatus
    ? `Status: ${productHistoryStatusLabel(event.fromStatus)} → ${to}`
    : `Status: ${to}`;
  return (
    <Box
      data-testid="discussion-status-row"
      sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.5, px: 1, color: "text.secondary" }}
    >
      <Activity size={14} aria-hidden />
      <Typography variant="caption" color="text.secondary">
        {status}
        {` · ${productHistorySourceLabel(event.source)}`}
        {hasText(event.actor) ? ` · ${event.actor}` : ""}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        <RelativeTime iso={event.occurredOn} />
      </Typography>
    </Box>
  );
}

interface ProductDiscussionTimelineCardProps {
  item: ProductDiscussionDetail;
  isFetching: boolean;
  onRefresh: () => void;
  /** Extra content under a comment (the page passes delivery chips / Retry for portal comments). */
  commentFooter?: (comment: ProductDiscussionComment) => ReactNode;
  /** Show only the newest N entries (the entry count in the header stays the total). Default: all. */
  limit?: number;
}

/** The discussion's conversation and status changes as one Activity-style timeline. */
export function ProductDiscussionTimelineCard({
  item,
  isFetching,
  onRefresh,
  commentFooter,
  limit,
}: ProductDiscussionTimelineCardProps): JSX.Element {
  const [newestFirst, setNewestFirst] = useState(true);
  const [fullscreenImageSrc, setFullscreenImageSrc] = useState<string | null>(null);
  const [fullscreenImageAlt, setFullscreenImageAlt] = useState<string | undefined>(undefined);
  const openImage = (src: string, alt?: string): void => {
    setFullscreenImageSrc(src);
    setFullscreenImageAlt(alt);
  };
  const count = discussionTimelineCount(item);
  const descriptionOption = hasText(item.description) ? { descriptionAt: item.createdOn ?? null } : undefined;
  const entries =
    limit === undefined
      ? buildDiscussionTimeline(
          item.conversation,
          item.statusHistory,
          newestFirst ? "newest" : "oldest",
          descriptionOption,
        )
      : (() => {
          // The newest N, shown in the chosen order.
          const newest = buildDiscussionTimeline(
            item.conversation,
            item.statusHistory,
            "newest",
            descriptionOption,
          ).slice(0, Math.max(0, limit));
          return newestFirst ? newest : newest.reverse();
        })();

  return (
    <Card sx={{ p: 2.5, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography variant="subtitle2">Activity timeline</Typography>
        <Chip size="small" variant="outlined" label={`${count} entries`} />
        <Box sx={{ flexGrow: 1 }} />
        <Chip
          size="small"
          variant="outlined"
          icon={newestFirst ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
          label={newestFirst ? "Newest first" : "Oldest first"}
          onClick={() => setNewestFirst((v) => !v)}
          aria-label={`Sort: ${newestFirst ? "newest first" : "oldest first"} (click to reverse)`}
        />
        <RefreshButton onRefresh={onRefresh} isFetching={isFetching} label="Refresh activity timeline" />
      </Box>
      {item.conversationTruncated && (
        <Typography variant="caption" color="text.secondary">
          Older comments are not shown.
        </Typography>
      )}
      {count === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No comments yet.
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
          {entries.map((e) =>
            e.kind === "description" ? (
              <DiscussionDescriptionEntry key="description" item={item} onImageClick={openImage} />
            ) : e.kind === "comment" ? (
              <DiscussionCommentEntry
                key={`c-${e.comment.id}`}
                comment={e.comment}
                workItemId={item.id}
                footer={commentFooter?.(e.comment)}
                onImageClick={openImage}
              />
            ) : (
              <DiscussionStatusRow key={`s-${e.event.id}`} event={e.event} />
            ),
          )}
        </Box>
      )}
      <ImageFullscreenModal
        open={!!fullscreenImageSrc}
        imageSrc={fullscreenImageSrc}
        imageAlt={fullscreenImageAlt}
        onClose={() => {
          setFullscreenImageSrc(null);
          setFullscreenImageAlt(undefined);
        }}
      />
    </Card>
  );
}
