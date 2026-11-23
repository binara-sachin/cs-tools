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
} from "@wso2/oxygen-ui";
import { GitBranch, RefreshCw } from "@wso2/oxygen-ui-icons-react";
import type { JSX } from "react";
import { useLocation } from "react-router";
import RefreshButton from "@components/RefreshButton";
import RelativeTime from "@components/RelativeTime";
import { useCaseProductWorkItems } from "@features/csm-cases/api/useCaseProductWorkItems";
import { NonStandardColumnHint } from "@features/csm-cases/components/ProductIssueSlaStanding";
import { useCaseRouteOverride } from "@context/case-tabs/CaseRouteOverrideContext";
import { useNavTransition } from "@hooks/useNavTransition";
import {
  productIssueStatusColor,
  productIssueStatusLabel,
  productLinkStateLabel,
} from "@features/csm-cases/utils/productWorkItems";

const PRODUCT_ISSUES_COLUMNS = ["Issue", "Status", "Last activity"];

interface ProductIssuesWidgetProps {
  /** UUID of the case whose linked product issues are listed. */
  caseId: string;
}

/**
 * Read-only list of the product issues (GitHub issues raised from the case,
 * tracked as work items) linked to this case; a row opens the
 * product issue's own page (a tab inside a case tab). The backing routes exist only when the
 * backend's `GIT_INTERNALS_ENABLED` is on. With it off they answer 404 (the
 * hook yields `null`), and this widget renders nothing at all — no frame, no
 * error — so the case page is unchanged. A 403 (not an internal caller) is
 * treated the same way; any other failure shows an error state.
 */
export function ProductIssuesWidget({ caseId }: ProductIssuesWidgetProps): JSX.Element | null {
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
    navigate(`/product-issues/${encodeURIComponent(id)}`, { state: { from, parentState } });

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
            Product issues{items.length > 0 ? ` (${items.length})` : ""}
          </Typography>
        </Box>
        <RefreshButton
          onRefresh={() => void refetch()}
          isFetching={isFetching}
          updatedAt={dataUpdatedAt}
          label="Refresh product issues"
        />
      </Box>

      {isLoading ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <Skeleton variant="text" width="60%" />
          <Skeleton variant="rounded" height={48} />
        </Box>
      ) : isError ? (
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1, py: 2 }}>
          <Typography variant="body2" color="error">
            Could not load product issues.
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
                {PRODUCT_ISSUES_COLUMNS.map((column) => (
                  <TableCell key={column} sx={{ whiteSpace: "nowrap" }}>
                    {column}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={PRODUCT_ISSUES_COLUMNS.length} align="center">
                    <Typography variant="body2" color="text.secondary">
                      No product issues linked to this case.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => {
                  const linkNote = productLinkStateLabel(item.linkState);
                  const { owner, repository, issueNumber } = item.github;
                  return (
                    <TableRow
                      key={item.id}
                      hover
                      onClick={() => openIssue(item.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openIssue(item.id);
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      aria-label={`Open product issue ${repository}#${issueNumber}`}
                      sx={{
                        cursor: "pointer",
                        "&:focus-visible": {
                          outline: "2px solid",
                          outlineColor: "primary.main",
                          outlineOffset: -2,
                        },
                      }}
                    >
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        <Tooltip title={`${owner}/${repository}#${issueNumber} · ${item.number} · ${item.title}`}>
                          <Typography variant="body2" component="span">
                            {repository}#{issueNumber}
                          </Typography>
                        </Tooltip>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, alignItems: "flex-start" }}>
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
                          <NonStandardColumnHint item={item} />
                        </Box>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        {item.lastActivityOn ? <RelativeTime iso={item.lastActivityOn} /> : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
}

export default ProductIssuesWidget;
