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

import {
  Box,
  Card,
  Chip,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  Button,
  Alert,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Link,
} from "@wso2/oxygen-ui";
import { GitBranch, Link as LinkIcon, RefreshCw, Unlink } from "@wso2/oxygen-ui-icons-react";
import { useRef, useState, type JSX } from "react";
import { useLocation } from "react-router";
import RefreshButton from "@components/RefreshButton";
import RelativeTime from "@components/RelativeTime";
import { useCaseProductWorkItems } from "@features/csm-cases/api/useCaseProductWorkItems";
import LinkProductDiscussionDialog from "@features/csm-cases/components/LinkProductDiscussionDialog";
import {
  productDiscussionLinkErrorMessage,
  useUnlinkProductDiscussion,
} from "@features/csm-cases/api/useProductDiscussionLinks";
import type { ProductDiscussionSummary } from "@features/csm-cases/types/productWorkItems";
import { NonStandardColumnHint } from "@features/csm-cases/components/ProductDiscussionSlaStanding";
import { useCaseRouteOverride } from "@context/case-tabs/CaseRouteOverrideContext";
import { useNavTransition } from "@hooks/useNavTransition";
import {
  productDiscussionStatusColor,
  productDiscussionStatusLabel,
  productLinkStateLabel,
} from "@features/csm-cases/utils/productWorkItems";

const visuallyHidden = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

const PRODUCT_DISCUSSIONS_COLUMNS = ["Discussion", "Status", "Last activity"];
const COLUMN_COUNT = PRODUCT_DISCUSSIONS_COLUMNS.length + 1;

/** Confirm dialog; its own component so the mutation exists only while it is open. */
function UnlinkProductDiscussionDialog({
  caseId,
  item,
  onClose,
}: {
  caseId: string;
  item: ProductDiscussionSummary;
  onClose: () => void;
}): JSX.Element {
  const unlink = useUnlinkProductDiscussion(caseId);
  const inFlight = useRef(false);
  const submit = (): void => {
    if (unlink.isPending || inFlight.current) return;
    inFlight.current = true;
    unlink.mutate(
      { workItemId: item.id },
      {
        onSuccess: onClose,
        onSettled: () => {
          inFlight.current = false;
        },
      },
    );
  };
  return (
    <Dialog open onClose={unlink.isPending ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Unlink product discussion?</DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          {`Unlink ${item.github.repository}#${item.github.issueNumber} from this case? A work note is added to the case. Nothing is posted on GitHub.`}
        </Typography>
        {unlink.isError && (
          <Alert severity="error" sx={{ mt: 1.5 }}>
            {productDiscussionLinkErrorMessage(unlink.error, "Could not unlink the product discussion. Try again.")}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={unlink.isPending}>
          Cancel
        </Button>
        <Button
          color="error"
          variant="contained"
          loading={unlink.isPending}
          onClick={submit}
        >
          Unlink
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function LinkExistingButton({ onClick }: { onClick: () => void }): JSX.Element {
  return (
    <Button
      size="small"
      variant="outlined"
      startIcon={<LinkIcon size={14} />}
      onClick={onClick}
      sx={{ textTransform: "none" }}
    >
      Link existing discussion
    </Button>
  );
}

interface ProductDiscussionsWidgetProps {
  /** UUID of the case whose linked product discussions are listed. */
  caseId: string;
  /** Show the link / unlink controls (caller: write permission and case not closed). */
  canWrite?: boolean;
  caseNumber?: string;
  productName?: string;
}

/** Whether this case is the issue's originating case (older backends send no `linkedCases`). */
function isOriginatingHere(item: ProductDiscussionSummary, caseId: string): boolean {
  if (item.linkedCases) return item.linkedCases.some((c) => c.id === caseId && c.originating);
  return item.case?.id === caseId && item.linkSource === "CREATION";
}

/**
 * Read-only list of the product discussions (GitHub issues raised from the case,
 * tracked as work items) linked to this case; a row opens the
 * product discussion's own page (a tab inside a case tab). The backing routes exist only when the
 * backend's `GIT_INTERNALS_ENABLED` is on. With it off they answer 404 (the
 * hook yields `null`), and this widget renders nothing at all — no frame, no
 * error — so the case page is unchanged. A 403 (not an internal caller) is
 * treated the same way; any other failure shows an error state.
 */
export function ProductDiscussionsWidget({
  caseId,
  canWrite = false,
  caseNumber,
  productName,
}: ProductDiscussionsWidgetProps): JSX.Element | null {
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } =
    useCaseProductWorkItems(caseId);
  // Always the REAL router: inside a case tab the override's navigate only
  // opens a tab and never updates the URL (reload, copied links and browser
  // Back would stay on the case). The real route goes through
  // `CaseDetailRouteSync`, which opens the tab while the case tab stays alive.
  // The override is read only for where this widget is "now" (from/parentState).
  const navigate = useNavTransition();
  const routedLocation = useLocation();
  const routeOverride = useCaseRouteOverride();
  const from = `${routeOverride?.pathname ?? routedLocation.pathname}${routeOverride?.search ?? routedLocation.search}`;
  const parentState = (routeOverride ? routeOverride.state : routedLocation.state) ?? null;
  const openIssue = (id: string): void =>
    navigate(`/product-discussions/${encodeURIComponent(id)}`, { state: { from, parentState } });

  const [linkOpen, setLinkOpen] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<ProductDiscussionSummary | null>(null);

  if (data === null) return null;
  if (isError && (error as { status?: number } | null)?.status === 403) return null;

  const items = data ?? [];

  return (
    <Card sx={{ p: 2.5, display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1,
          flexWrap: "wrap",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <GitBranch size={16} />
          <Typography variant="subtitle2">
            Product discussions{items.length > 0 ? ` (${items.length})` : ""}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          {canWrite && <LinkExistingButton onClick={() => setLinkOpen(true)} />}
          <RefreshButton
            onRefresh={() => void refetch()}
            isFetching={isFetching}
            updatedAt={dataUpdatedAt}
            label="Refresh product discussions"
          />
        </Box>
      </Box>

      {isLoading ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <Skeleton variant="text" width="60%" />
          <Skeleton variant="rounded" height={48} />
        </Box>
      ) : isError ? (
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1, py: 2 }}>
          <Typography variant="body2" color="error">
            Could not load product discussions.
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
      ) : (
        <TableContainer>
          <Table size="small" sx={{ width: "100%" }}>
            <TableHead>
              <TableRow>
                {PRODUCT_DISCUSSIONS_COLUMNS.map((column) => (
                  <TableCell key={column} sx={{ whiteSpace: "nowrap" }}>
                    {column}
                  </TableCell>
                ))}
                <TableCell sx={{ width: 1 }}>
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={COLUMN_COUNT} align="center">
                    <Typography variant="body2" color="text.secondary">
                      No product discussions linked to this case.
                    </Typography>
                    {canWrite && (
                      <Box sx={{ mt: 1 }}>
                        <LinkExistingButton onClick={() => setLinkOpen(true)} />
                      </Box>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => {
                  const linkNote = productLinkStateLabel(item.linkState);
                  const { owner, repository, issueNumber } = item.github;
                  const originatingHere = isOriginatingHere(item, caseId);
                  return (
                    <TableRow
                      key={item.id}
                      hover
                      onClick={() => openIssue(item.id)}
                      sx={{ cursor: "pointer" }}
                    >
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        <Tooltip title={`${owner}/${repository}#${issueNumber} · ${item.number} · ${item.title}`}>
                          <Link
                            component="button"
                            type="button"
                            variant="body2"
                            aria-label={`Open product discussion ${repository}#${issueNumber}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openIssue(item.id);
                            }}
                          >
                            {repository}#{issueNumber}
                          </Link>
                        </Tooltip>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, alignItems: "flex-start" }}>
                          <Chip
                            size="small"
                            variant="outlined"
                            color={productDiscussionStatusColor(item)}
                            label={productDiscussionStatusLabel(item)}
                          />
                          {linkNote && (
                            <Typography variant="caption" color="text.secondary">
                              {linkNote}
                            </Typography>
                          )}
                          <NonStandardColumnHint item={item} />
                        </Box>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        {item.lastActivityOn ? <RelativeTime iso={item.lastActivityOn} /> : "—"}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }} align="right">
                        {originatingHere ? (
                          <Chip size="small" variant="outlined" label="Raised here" />
                        ) : (
                          canWrite && (
                            <Tooltip title="Unlink from this case">
                              <IconButton
                                size="small"
                                aria-label="Unlink from this case"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUnlinkTarget(item);
                                }}
                                onKeyDown={(e) => e.stopPropagation()}
                              >
                                <Unlink size={14} />
                              </IconButton>
                            </Tooltip>
                          )
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {linkOpen && (
        <LinkProductDiscussionDialog
          caseId={caseId}
          caseNumber={caseNumber}
          productName={productName}
          onClose={() => setLinkOpen(false)}
        />
      )}

      {unlinkTarget && (
        <UnlinkProductDiscussionDialog
          caseId={caseId}
          item={unlinkTarget}
          onClose={() => setUnlinkTarget(null)}
        />
      )}
    </Card>
  );
}

export default ProductDiscussionsWidget;
