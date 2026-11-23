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

import { Box, Button, Chip, Divider, Link, Skeleton, Typography } from "@wso2/oxygen-ui";
import { ArrowLeft, RefreshCw } from "@wso2/oxygen-ui-icons-react";
import { useState, type JSX } from "react";
import { useLocation } from "react-router";
import type {
  ProductGitHubCommand,
  ProductIssueComment,
} from "@features/csm-cases/types/productWorkItems";
import {
  NonStandardColumnHint,
  ProductIssueSlaStanding,
} from "@features/csm-cases/components/ProductIssueSlaStanding";
import { usePortalAccess } from "@context/current-user/usePortalAccess";
import {
  type ProductIssueActionContext,
  ProductIssueActions,
  ProductIssueCommentBox,
} from "@features/csm-cases/components/ProductIssueWriteBack";
import { useProductWorkItem } from "@features/csm-cases/api/useProductWorkItem";
import { useRetryProductIssueCommand } from "@features/csm-cases/api/useProductIssueActions";
import {
  productHistorySourceLabel,
  productHistoryStatusLabel,
  productIssueStatusColor,
  productIssueStatusLabel,
  productLinkStateLabel,
} from "@features/csm-cases/utils/productWorkItems";
import { useCaseRouteOverride } from "@context/case-tabs/CaseRouteOverrideContext";
import { useReportCaseTabMeta } from "@features/case-tabs/hooks/useReportCaseTabMeta";
import { useReportCaseTabDraft } from "@features/case-tabs/hooks/useReportCaseTabDraft";
import { useNavTransition } from "@hooks/useNavTransition";
import { useNormalizedIdParam } from "@hooks/useNormalizedIdParam";
import { formatAbsoluteForUser } from "@utils/dateTime";
import { isHttpUrl } from "@utils/isHttpUrl";

const DEFAULT_BACK_PATH = "/cases";

/**
 * One product issue as a page (and as an in-app tab, see `CaseDetailRouteSync`):
 * its status, the conversation and the status history. Comment bodies are
 * untrusted GitHub markdown, so they are rendered as plain text (line breaks
 * kept via `white-space: pre-wrap`) — never as HTML and never through a
 * markdown renderer.
 */
export default function ProductIssueDetailPage(): JSX.Element {
  // Real router hooks are called unconditionally; their values are used only
  // when this instance is not part of an open tab (same pattern as
  // `CsmChangeRequestDetailPage`).
  const routedId = useNormalizedIdParam("id");
  const routedNavigate = useNavTransition();
  const routedLocationState = useLocation().state;
  const routeOverride = useCaseRouteOverride();
  const id = routeOverride?.caseId ?? routedId;
  // Back always uses the REAL router: through the override, a Back to
  // `/cases/X` would only call `openTab` and never change the URL. Handing
  // `parentState` back also keeps the case's own stored Back target intact.
  const backState = (routeOverride ? routeOverride.state : routedLocationState) as
    | { from?: string; parentState?: unknown }
    | undefined;
  const backTarget = backState?.from ?? DEFAULT_BACK_PATH;

  const { data: item, isLoading, isError, refetch } = useProductWorkItem(id);
  useReportCaseTabMeta(id, {
    label: item ? `${item.github.repository}#${item.github.issueNumber}` : undefined,
    internalId: item?.number,
    subject: item?.title,
  });
  const [hasDraft, setHasDraft] = useState(false);

  const url = item?.github.htmlUrl;
  const linkNote = item ? productLinkStateLabel(item.linkState) : null;
  const conversation = item?.conversation ?? [];
  const history = item?.statusHistory ?? [];
  const { canWrite } = usePortalAccess();
  // The comment box renders only for a writer on an ACTIVE link (same
  // condition as `ProductIssueCommentBox`); once it unmounts its text is gone,
  // so a stale `hasDraft` must not keep the tab's close-confirm armed.
  useReportCaseTabDraft(id, hasDraft && canWrite && item?.linkState === "ACTIVE");
  const retry = useRetryProductIssueCommand(id ?? "");
  const [actionError, setActionError] = useState<string | null>(null);
  const ctx: ProductIssueActionContext = {
    setActionError,
    retrying: retry.isPending,
    retry: (commandId) => {
      setActionError(null);
      retry.mutate({ commandId }, { onError: (e) => setActionError(e.message) });
    },
  };
  const commands = item?.commands ?? [];

  /** Delivery of a portal comment: the command's live status wins over the
   * comment's own flag, which only refreshes with the next detail fetch. */
  const deliveryOf = (
    comment: ProductIssueComment,
  ): { status: "PENDING" | "FAILED" | "CANCELLED" | null; command?: ProductGitHubCommand } => {
    const command = commands.find(
      (c) => c.id === comment.commandId || (c.commentId && c.commentId === comment.id),
    );
    const status = command?.status ?? comment.delivery;
    return status === "PENDING" || status === "FAILED" || status === "CANCELLED" ? { status, command } : { status: null };
  };

  const BackButton = (
    <Button
      variant="text"
      size="small"
      startIcon={<ArrowLeft size={16} />}
      onClick={() => routedNavigate(backTarget, { state: backState?.parentState ?? undefined })}
      sx={{ alignSelf: "flex-start" }}
    >
      Back
    </Button>
  );

  if (isLoading) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <Skeleton variant="rounded" height={32} width={240} />
        <Skeleton variant="rounded" height={160} />
      </Box>
    );
  }

  if (isError) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {BackButton}
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1 }}>
          <Typography variant="body2" color="error">
            Could not load this product issue.
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshCw size={14} />}
            onClick={() => void refetch()}
            sx={{ textTransform: "none" }}
          >
            Retry
          </Button>
        </Box>
      </Box>
    );
  }

  if (!item) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {BackButton}
        <Typography variant="h5">Product issue not found</Typography>
        <Typography variant="body2" color="text.secondary">
          This product issue was not found.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {BackButton}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, flexWrap: "wrap" }}>
          <Typography variant="h5" component="h1">
            {item.title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {item.number}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Chip
            size="small"
            variant="outlined"
            color={productIssueStatusColor(item)}
            label={productIssueStatusLabel(item)}
          />
          {linkNote && (
            <Typography variant="caption" color="text.secondary">
              {linkNote}
            </Typography>
          )}
          {url && isHttpUrl(url) && (
            <Link
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              variant="body2"
              aria-label={`${item.number} on GitHub`}
            >
              {item.github.owner}/{item.github.repository}#{item.github.issueNumber}
            </Link>
          )}
          {item.priority && <Chip size="small" variant="outlined" label={item.priority} />}
          {item.category && <Chip size="small" variant="outlined" label={item.category} />}
        </Box>
        <NonStandardColumnHint item={item} />
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography variant="caption" color="text.secondary">
            SLA
          </Typography>
          <ProductIssueSlaStanding sla={item.sla} />
        </Box>
      </Box>

      <Divider />

            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <Typography variant="subtitle2">Conversation</Typography>
              {item.conversationTruncated && (
                <Typography variant="caption" color="text.secondary">
                  Older comments are not shown.
                </Typography>
              )}
              {conversation.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No comments yet.
                </Typography>
              ) : (
                conversation.map((comment) => {
                  const delivery = deliveryOf(comment);
                  return (
                  <Box
                    key={comment.id}
                    sx={{
                      border: 1,
                      borderColor: "divider",
                      borderRadius: 1,
                      p: 1.5,
                      display: "flex",
                      flexDirection: "column",
                      gap: 0.5,
                    }}
                  >
                    <Box sx={{ display: "flex", gap: 1, alignItems: "baseline", flexWrap: "wrap" }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {comment.author}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatAbsoluteForUser(comment.createdOn) ?? "—"}
                        {comment.origin ? ` · ${comment.origin === "GITHUB" ? "GitHub" : "Portal"}` : ""}
                      </Typography>
                    </Box>
                    <Typography
                      variant="body2"
                      sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                    >
                      {comment.body}
                    </Typography>
                    {delivery.status === "PENDING" && (
                      <Chip size="small" variant="outlined" label="Pending" sx={{ alignSelf: "flex-start" }} />
                    )}
                    {delivery.status === "CANCELLED" && (
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                        <Chip size="small" variant="outlined" color="warning" label="Not sent" />
                        {delivery.command?.lastError && (
                          <Typography variant="caption" color="text.secondary">
                            {delivery.command.lastError}
                          </Typography>
                        )}
                      </Box>
                    )}
                    {delivery.status === "FAILED" && (
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                        <Chip size="small" variant="outlined" color="error" label="Failed" />
                        {delivery.command?.lastError && (
                          <Typography variant="caption" color="error">
                            {delivery.command.lastError}
                          </Typography>
                        )}
                        {canWrite && delivery.command && (
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={retry.isPending}
                            onClick={() => ctx.retry((delivery.command as ProductGitHubCommand).id)}
                            sx={{ textTransform: "none" }}
                          >
                            Retry
                          </Button>
                        )}
                      </Box>
                    )}
                  </Box>
                  );
                })
              )}
              {actionError && (
                <Typography variant="body2" color="error" role="alert">
                  {actionError}
                </Typography>
              )}
              <ProductIssueCommentBox item={item} ctx={ctx} onDraftChange={setHasDraft} />
              <ProductIssueActions item={item} ctx={ctx} />
            </Box>


      <Divider />

            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
              <Typography variant="subtitle2">Status history</Typography>
              {history.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No status changes recorded.
                </Typography>
              ) : (
                <Box component="ul" sx={{ m: 0, pl: 2.5, display: "flex", flexDirection: "column", gap: 0.5 }}>
                  {history.map((ev) => (
                    <Typography component="li" variant="body2" key={ev.id}>
                      {ev.fromStatus ? productHistoryStatusLabel(ev.fromStatus) : "—"}
                      {" → "}
                      {productHistoryStatusLabel(ev.toStatus)}
                      <Typography component="span" variant="caption" color="text.secondary">
                        {" · "}
                        {formatAbsoluteForUser(ev.occurredOn) ?? "—"}
                        {" · "}
                        {productHistorySourceLabel(ev.source)}
                        {ev.actor ? ` · ${ev.actor}` : ""}
                      </Typography>
                    </Typography>
                  ))}
                </Box>
              )}
            </Box>
    </Box>
  );
}
