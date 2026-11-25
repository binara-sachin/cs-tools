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

import { Alert, Box, Button, Card, Chip, Skeleton, Tab, Tabs, Typography } from "@wso2/oxygen-ui";
import { Activity, ArrowLeft, Clock, RefreshCw } from "@wso2/oxygen-ui-icons-react";
import { useState, type JSX, type ReactNode } from "react";
import { useLocation } from "react-router";
import type {
  ProductGitHubCommand,
  ProductDiscussionComment,
} from "@features/csm-cases/types/productWorkItems";
import { NonStandardColumnHint } from "@features/csm-cases/components/ProductDiscussionSlaStanding";
import { usePortalAccess } from "@context/current-user/usePortalAccess";
import {
  ProductDiscussionActionsProvider,
  ProductDiscussionActionStatus,
  ProductDiscussionCommentBox,
  ProductDiscussionStateMenu,
} from "@features/csm-cases/components/ProductDiscussionWriteBack";
import type { ProductDiscussionActionContext } from "@features/csm-cases/components/productDiscussionActionState";
import ProductDiscussionOverview from "@features/csm-cases/components/ProductDiscussionOverview";
import SemanticChip from "@components/SemanticChip";
import { WorkItemSlaCard } from "@features/csm-sla/components/WorkItemSlaCard";
import { productDiscussionSlaToRow } from "@features/csm-sla/utils/productDiscussionSlaRow";
import { ProductDiscussionStatusTimeline } from "@features/csm-sla/components/ProductDiscussionStatusTimeline";
import { useQueryParamTabs } from "@hooks/useSectionTabs";
import { creatorOf, hasText, productPriorityRole } from "@features/csm-cases/utils/productDiscussionInfo";
import { useProductWorkItem } from "@features/csm-cases/api/useProductWorkItem";
import { useRetryProductDiscussionCommand } from "@features/csm-cases/api/useProductDiscussionActions";
import {
  productDiscussionStatusColor,
  productDiscussionStatusLabel,
  productLinkStateLabel,
} from "@features/csm-cases/utils/productWorkItems";
import { useCaseRouteOverride } from "@context/case-tabs/CaseRouteOverrideContext";
import { useReportCaseTabMeta } from "@features/case-tabs/hooks/useReportCaseTabMeta";
import { useReportCaseTabDraft } from "@features/case-tabs/hooks/useReportCaseTabDraft";
import { useNavTransition } from "@hooks/useNavTransition";
import { useNormalizedIdParam } from "@hooks/useNormalizedIdParam";
import { formatAbsoluteForUser } from "@utils/dateTime";

const DEFAULT_BACK_PATH = "/cases";

type ProductDiscussionTabId = "activities" | "sla";
const TAB_DEFS: Array<{ id: ProductDiscussionTabId; label: string; icon: JSX.Element }> = [
  { id: "activities", label: "Activities", icon: <Activity size={16} /> },
  { id: "sla", label: "SLA", icon: <Clock size={16} /> },
];
const TAB_IDS: readonly ProductDiscussionTabId[] = TAB_DEFS.map((t) => t.id);

/** One entry of the conversation: the issue description or a comment. `body`
 * is untrusted GitHub markdown, rendered as plain text only (line breaks kept,
 * long tokens wrapped), never as HTML or through a markdown renderer. */
function ConversationEntry({
  author,
  when,
  origin,
  body,
  label,
  children,
}: {
  author: string;
  when?: string | null;
  origin?: "PORTAL" | "GITHUB" | null;
  body: string;
  /** Marks a special entry (the issue description). */
  label?: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <Card
      variant="outlined"
      sx={{ p: 1.5, display: "flex", flexDirection: "column", gap: 0.5, minWidth: 0 }}
    >
      <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {author}
        </Typography>
        {label && <Chip size="small" variant="outlined" label={label} />}
        <Typography variant="caption" color="text.secondary">
          {formatAbsoluteForUser(when) ?? "—"}
          {origin ? ` · ${origin === "GITHUB" ? "GitHub" : "Portal"}` : ""}
        </Typography>
      </Box>
      <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {body}
      </Typography>
      {children}
    </Card>
  );
}

/**
 * One product discussion as a page (and as an in-app tab, see `CaseDetailRouteSync`),
 * laid out like the support case page: header, Overview card, then Activities
 * (the description and the conversation) and SLA (the SLA table and the status
 * timeline) tabs kept in `?tab=`. The description and comment bodies are
 * untrusted GitHub markdown, so they are rendered as plain text (line breaks
 * kept via `white-space: pre-wrap`) — never as HTML and never through a
 * markdown renderer.
 */
export default function ProductDiscussionDetailPage(): JSX.Element {
  // Real router hooks are called unconditionally; their values are used only
  // when this instance is not part of an open tab (same pattern as
  // `CsmChangeRequestDetailPage`).
  const routedId = useNormalizedIdParam("id");
  const routedNavigate = useNavTransition();
  const routedLocation = useLocation();
  const routedLocationState = routedLocation.state;
  const routeOverride = useCaseRouteOverride();
  const id = routeOverride?.caseId ?? routedId;
  // Back always uses the REAL router: through the override, a Back to
  // `/cases/X` would only call `openTab` and never change the URL. Handing
  // `parentState` back also keeps the case's own stored Back target intact.
  const backState = (routeOverride ? routeOverride.state : routedLocationState) as
    | { from?: string; parentState?: unknown }
    | undefined;
  const backTarget = backState?.from ?? DEFAULT_BACK_PATH;

  const { data: item, isLoading, isError, isFetching, dataUpdatedAt, refetch } = useProductWorkItem(id);
  useReportCaseTabMeta(id, {
    label: item ? `${item.github.repository}#${item.github.issueNumber}` : undefined,
    internalId: item?.number,
    subject: item?.title,
  });
  const [hasDraft, setHasDraft] = useState(false);
  const { activeTab, setActiveTab } = useQueryParamTabs<ProductDiscussionTabId>(TAB_IDS, "activities");

  const linkNote = item ? productLinkStateLabel(item.linkState) : null;
  const conversation = item?.conversation ?? [];
  const { canWrite } = usePortalAccess();
  // The comment box renders only for a writer on an ACTIVE link (same
  // condition as `ProductDiscussionCommentBox`); once it unmounts its text is gone,
  // so a stale `hasDraft` must not keep the tab's close-confirm armed.
  useReportCaseTabDraft(id, hasDraft && canWrite && item?.linkState === "ACTIVE");
  const retry = useRetryProductDiscussionCommand(id ?? "");
  const [actionError, setActionError] = useState<string | null>(null);
  const ctx: ProductDiscussionActionContext = {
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
    comment: ProductDiscussionComment,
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
            Could not load this product discussion.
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
        <Typography variant="h5">Product discussion not found</Typography>
        <Typography variant="body2" color="text.secondary">
          This product discussion was not found.
        </Typography>
      </Box>
    );
  }

  // Back from the linked case returns to this page, with this page's own Back
  // target kept as the parent state (the same `{ from, parentState }` shape).
  const caseLinkState = {
    from: `${routeOverride ? routeOverride.pathname : routedLocation.pathname}${routeOverride ? routeOverride.search : routedLocation.search}`,
    parentState: backState,
  };
  const slaRow = productDiscussionSlaToRow(item.sla);
  const descriptionAuthor = creatorOf(item) ?? "Discussion description";

  return (
    <ProductDiscussionActionsProvider item={item} ctx={ctx}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
        {BackButton}

        <Box
          sx={{
            display: "flex",
            gap: 2,
            alignItems: "flex-start",
            flexWrap: { xs: "wrap", md: "nowrap" },
            justifyContent: "space-between",
          }}
        >
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
            <Typography
              variant="h6"
              sx={{ fontFamily: "monospace", fontWeight: 700, letterSpacing: 0.2, lineHeight: 1.2 }}
            >
              <Box component="span" sx={{ color: "text.secondary" }}>
                {item.number}
              </Box>
              <Box component="span" sx={{ color: "text.disabled", mx: 0.25 }}>
                /
              </Box>
              <Box component="span" sx={{ color: "text.primary" }}>
                {item.github.repository}#{item.github.issueNumber}
              </Box>
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Chip size="small" variant="outlined" label="Product Discussion" sx={{ fontWeight: 600 }} />
              {item.priority && (
                <SemanticChip role={productPriorityRole(item.priority)} label={item.priority} bold />
              )}
              <SemanticChip role={productDiscussionStatusColor(item)} label={productDiscussionStatusLabel(item)} />
              {item.category && <Chip size="small" variant="outlined" label={item.category} />}
              {linkNote && (
                <Typography variant="caption" color="text.secondary">
                  {linkNote}
                </Typography>
              )}
            </Box>
            <NonStandardColumnHint item={item} />
            <Typography variant="h5" component="h1" sx={{ overflowWrap: "anywhere" }}>
              {item.title}
            </Typography>
          </Box>
          <Box sx={{ flexShrink: 0, alignSelf: { xs: "stretch", md: "flex-start" } }}>
            <ProductDiscussionStateMenu item={item} />
          </Box>
        </Box>

        <ProductDiscussionActionStatus />
        {/* Outside the tab panels: Change state works from every tab. */}
        {actionError && (
          <Alert severity="error" role="alert">
            {actionError}
          </Alert>
        )}

        <ProductDiscussionOverview item={item} caseLinkState={caseLinkState} />

        <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
          <Tabs
            value={activeTab}
            onChange={(_, v) => setActiveTab(v as ProductDiscussionTabId)}
            variant="scrollable"
            scrollButtons="auto"
          >
            {TAB_DEFS.map((t) => (
              <Tab
                key={t.id}
                value={t.id}
                icon={t.icon}
                iconPosition="start"
                label={t.label}
                sx={{ minHeight: 44, textTransform: "none" }}
              />
            ))}
          </Tabs>
        </Box>

        {/* Kept mounted while another tab shows, so a half-written comment
            survives a tab switch (and the tab's draft flag stays true). */}
        <Box
          role="tabpanel"
          hidden={activeTab !== "activities"}
          sx={{ display: activeTab === "activities" ? "flex" : "none", flexDirection: "column", gap: 1.5 }}
        >
          {hasText(item.description) && (
            <ConversationEntry
              author={descriptionAuthor}
              when={item.createdOn}
              origin="GITHUB"
              body={item.description}
              label="Discussion description"
            />
          )}
          {item.conversationTruncated && (
            <Typography variant="caption" color="text.secondary">
              Older comments are not shown.
            </Typography>
          )}
          {conversation.length === 0 && !hasText(item.description) && (
            <Typography variant="body2" color="text.secondary">
              No comments yet.
            </Typography>
          )}
          {conversation.map((comment) => {
            const delivery = deliveryOf(comment);
            return (
              <ConversationEntry
                key={comment.id}
                author={comment.author}
                when={comment.createdOn}
                origin={comment.origin}
                body={comment.body}
              >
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
              </ConversationEntry>
            );
          })}
          <ProductDiscussionCommentBox item={item} ctx={ctx} onDraftChange={setHasDraft} />
        </Box>

        {activeTab === "sla" && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {/* The work item SLA search never returns a product discussion's clock, so
                the one row comes from the detail's own standing. */}
            <WorkItemSlaCard
              slas={slaRow ? [slaRow] : []}
              count={slaRow ? 1 : 0}
              isLoading={false}
              isError={false}
              isFetching={isFetching}
              dataUpdatedAt={dataUpdatedAt}
              onRefresh={() => void refetch()}
              workItemLabel="product discussion"
            />
            <ProductDiscussionStatusTimeline history={item.statusHistory ?? []} openedAt={item.createdOn} />
          </Box>
        )}
      </Box>
    </ProductDiscussionActionsProvider>
  );
}
