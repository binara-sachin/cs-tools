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

import { Alert, Box, Button, Card, Chip, Link, Skeleton, Typography } from "@wso2/oxygen-ui";
import { ExternalLink } from "@wso2/oxygen-ui-icons-react";
import { useState, type JSX } from "react";
import { useLocation } from "react-router";
import SemanticChip from "@components/SemanticChip";
import { useCaseRouteOverride } from "@context/case-tabs/CaseRouteOverrideContext";
import { useReportCaseTabDraft } from "@features/case-tabs/hooks/useReportCaseTabDraft";
import { useNavTransition } from "@hooks/useNavTransition";
import { useRetryProductDiscussionCommand } from "@features/csm-cases/api/useProductDiscussionActions";
import { useProductWorkItem } from "@features/csm-cases/api/useProductWorkItem";
import { UnlinkProductDiscussionDialog } from "@features/csm-cases/components/ProductDiscussionsWidget";
import OriginatingCaseIcon from "@features/csm-cases/components/OriginatingCaseIcon";
import ProductDiscussionOverview from "@features/csm-cases/components/ProductDiscussionOverview";
import { ProductDiscussionSlaChip } from "@features/csm-cases/components/ProductDiscussionSlaStanding";
import { ProductDiscussionTimelineCard } from "@features/csm-cases/components/ProductDiscussionTimeline";
import {
  ProductDiscussionActionsProvider,
  ProductDiscussionActionStatus,
  ProductDiscussionComposer,
  ProductDiscussionStateMenu,
} from "@features/csm-cases/components/ProductDiscussionWriteBack";
import {
  useComposedKey,
  type ProductDiscussionActionContext,
} from "@features/csm-cases/components/productDiscussionActionState";
import { RaiseProductDiscussionDialog } from "@features/csm-cases/components/RaiseProductDiscussionDialog";
import type {
  ProductDiscussionDetail,
  ProductDiscussionSummary,
} from "@features/csm-cases/types/productWorkItems";
import {
  productPriorityLabel,
  productPriorityRole,
  productResponseSlaName,
} from "@features/csm-cases/utils/productDiscussionInfo";
import { followUpInitialValues } from "@features/csm-cases/utils/raiseProductDiscussion";
import {
  isOriginatingHere,
  productDiscussionStatusColor,
  productDiscussionStatusLabel,
} from "@features/csm-cases/utils/productWorkItems";
import { isHttpUrl } from "@utils/isHttpUrl";

/** How many of the newest timeline entries the card shows. */
const LATEST_ACTIVITY_LIMIT = 3;

export interface CaseProductDiscussionCardProps {
  /** The one discussion linked to the case (from the list; the detail is fetched here). */
  summary: ProductDiscussionSummary;
  caseId: string;
  /** Write permission and an open case: unlink is offered only then. */
  canWrite?: boolean;
  /** Why raising a follow-up is not possible on this case, or null. */
  raiseDisabledReason?: string | null;
  /** Set when the case is read-only for this user (closed case, read-only access). */
  readOnlyReason?: string | null;
}

function TitleRow({
  item,
  originatingHere,
}: {
  item: ProductDiscussionSummary;
  originatingHere: boolean;
}): JSX.Element {
  const { owner, repository, issueNumber, htmlUrl } = item.github;
  const issueName = `${owner}/${repository}#${issueNumber}`;
  const priority = productPriorityLabel(item.priority);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <Typography variant="subtitle2" sx={{ fontFamily: "monospace", color: "text.secondary" }}>
        {item.number}
      </Typography>
      <Typography variant="subtitle1" noWrap sx={{ maxWidth: 480, fontWeight: 600 }} title={item.title}>
        {item.title}
      </Typography>
      {htmlUrl && isHttpUrl(htmlUrl) ? (
        <Link
          href={htmlUrl}
          target="_blank"
          rel="noopener noreferrer"
          variant="body2"
          aria-label={`Git issue ${issueName} on GitHub`}
        >
          {issueName}
        </Link>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {issueName}
        </Typography>
      )}
      <Chip
        size="small"
        variant="outlined"
        color={productDiscussionStatusColor(item)}
        label={productDiscussionStatusLabel(item)}
      />
      {priority && <SemanticChip role={productPriorityRole(item.priority)} label={priority} />}
      {item.category && <Chip size="small" variant="outlined" label={item.category} />}
      {originatingHere && <OriginatingCaseIcon />}
    </Box>
  );
}

function SlaSummary({ item }: { item: ProductDiscussionDetail }): JSX.Element {
  const priorityText = item.priority?.trim() ?? "";
  if (!/^P[0-3]$/i.test(priorityText)) {
    return (
      <Typography variant="body2" color="text.secondary">
        {priorityText === "" ? "No SLA (no priority)" : `No SLA (unrecognised priority: ${priorityText})`}
      </Typography>
    );
  }
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        <Typography variant="caption" color="text.secondary">
          {productResponseSlaName(item.priority)}
        </Typography>
        <ProductDiscussionSlaChip sla={item.responseSla} />
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        <Typography variant="caption" color="text.secondary">
          Resolution
        </Typography>
        <ProductDiscussionSlaChip sla={item.sla} />
      </Box>
    </Box>
  );
}

/** The card's body once the detail has loaded; owns the composer and the follow-up dialog. */
function LoadedBody({
  item,
  caseId,
  canWrite,
  raiseDisabledReason,
  readOnlyReason,
  originatingHere,
  isFetching,
  onRefresh,
  caseLinkState,
  onViewFull,
}: {
  item: ProductDiscussionDetail;
  caseId: string;
  canWrite: boolean;
  raiseDisabledReason: string | null;
  readOnlyReason: string | null;
  originatingHere: boolean;
  isFetching: boolean;
  onRefresh: () => void;
  caseLinkState: unknown;
  onViewFull: () => void;
}): JSX.Element {
  const retry = useRetryProductDiscussionCommand(item.id);
  const [actionError, setActionError] = useState<string | null>(null);
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [draftSourceMode, setDraftSourceMode] = useState(false);
  // An unsent comment asks for confirmation when the case tab is closed.
  useReportCaseTabDraft(caseId, composerOpen || draft.trim().length > 0);
  const composedKey = useComposedKey();
  const ctx: ProductDiscussionActionContext = {
    setActionError,
    retrying: retry.isPending,
    retry: (commandId) => {
      setActionError(null);
      retry.mutate({ commandId }, { onError: (e) => setActionError(e.message) });
    },
    followUp: {
      onRaise: () => setFollowUpOpen(true),
      disabledReason: readOnlyReason ?? raiseDisabledReason,
    },
  };
  const githubUrl = item.github.htmlUrl && isHttpUrl(item.github.htmlUrl) ? item.github.htmlUrl : null;

  return (
    <ProductDiscussionActionsProvider item={item} ctx={ctx}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <ProductDiscussionOverview item={item} caseLinkState={caseLinkState} />
        <SlaSummary item={item} />

        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <ProductDiscussionStateMenu item={item} />
          {githubUrl && (
            <Button
              size="small"
              variant="outlined"
              component="a"
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<ExternalLink size={14} />}
              sx={{ textTransform: "none" }}
            >
              Open on GitHub
            </Button>
          )}
          {canWrite && !originatingHere && (
            <Button
              size="small"
              variant="outlined"
              color="error"
              onClick={() => setUnlinkOpen(true)}
              sx={{ textTransform: "none" }}
            >
              Unlink from this case
            </Button>
          )}
        </Box>
        <ProductDiscussionActionStatus />
        {actionError && (
          <Alert severity="error" role="alert">
            {actionError}
          </Alert>
        )}

        <ProductDiscussionComposer
          item={item}
          open={composerOpen}
          onOpenChange={setComposerOpen}
          draft={draft}
          onDraftChange={setDraft}
          sourceMode={draftSourceMode}
          onSourceModeChange={setDraftSourceMode}
          composedKey={composedKey}
        />

        <ProductDiscussionTimelineCard
          item={item}
          isFetching={isFetching}
          onRefresh={onRefresh}
          limit={LATEST_ACTIVITY_LIMIT}
        />
        <Box>
          <Button size="small" variant="outlined" onClick={onViewFull} sx={{ textTransform: "none" }}>
            View full discussion
          </Button>
        </Box>
      </Box>

      <RaiseProductDiscussionDialog
        caseId={caseId}
        open={followUpOpen}
        onClose={() => setFollowUpOpen(false)}
        initialValues={followUpInitialValues(item)}
      />
      {unlinkOpen && (
        <UnlinkProductDiscussionDialog caseId={caseId} item={item} onClose={() => setUnlinkOpen(false)} />
      )}
    </ProductDiscussionActionsProvider>
  );
}

/**
 * The single product discussion linked to a case, in one card: title and chips,
 * key facts, SLA clocks, the three newest activity entries, the write-back
 * controls (same gating as the discussion's own page) and a link to the full page.
 */
export function CaseProductDiscussionCard({
  summary,
  caseId,
  canWrite = false,
  raiseDisabledReason = null,
  readOnlyReason = null,
}: CaseProductDiscussionCardProps): JSX.Element {
  const { data: detail, isError, isFetching, refetch } = useProductWorkItem(summary.id);
  // Always the REAL router for the navigation (a case tab's override navigate
  // only opens a tab); the override is read only for where this card is "now".
  const navigate = useNavTransition();
  const routedLocation = useLocation();
  const routeOverride = useCaseRouteOverride();
  const from = `${routeOverride?.pathname ?? routedLocation.pathname}${routeOverride?.search ?? routedLocation.search}`;
  const parentState = (routeOverride ? routeOverride.state : routedLocation.state) ?? null;
  const caseLinkState = { from, parentState };
  const originatingHere = isOriginatingHere(summary, caseId);

  return (
    <Card sx={{ p: 2.5, display: "flex", flexDirection: "column", gap: 2 }}>
      <TitleRow item={detail ?? summary} originatingHere={originatingHere} />
      {detail ? (
        <LoadedBody
          item={detail}
          caseId={caseId}
          canWrite={canWrite}
          raiseDisabledReason={raiseDisabledReason}
          readOnlyReason={readOnlyReason}
          originatingHere={originatingHere}
          isFetching={isFetching}
          onRefresh={() => void refetch()}
          caseLinkState={caseLinkState}
          onViewFull={() =>
            navigate(`/product-discussions/${encodeURIComponent(summary.id)}`, { state: caseLinkState })
          }
        />
      ) : detail === null ? (
        <Typography variant="body2" color="text.secondary">
          This product discussion was not found.
        </Typography>
      ) : isError ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => void refetch()} sx={{ textTransform: "none" }}>
              Retry
            </Button>
          }
        >
          Could not load this product discussion.
        </Alert>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }} aria-busy="true">
          <Skeleton variant="rounded" height={72} />
          <Skeleton variant="text" width="40%" />
          <Skeleton variant="rounded" height={96} />
        </Box>
      )}
    </Card>
  );
}

export default CaseProductDiscussionCard;
