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

import type { ReactNode } from "react";
import { Box, MenuItem } from "@mui/material";
import { Outlet, useMatch } from "react-router";
import { useOverview } from "@api/hooks";
import type { Overview } from "@api/types";
import { FetchProgressBar, FetchProgressProvider } from "@components/FetchProgressBar";
import { FilterSelect } from "@components/FilterSelect";
import { IssueSearchBox } from "@components/IssueSearchBox";
import { RelativeTime } from "@components/RelativeTime";
import { UserProfile } from "@components/UserProfile";
import { useFetchProgressActive } from "@lib/fetchProgress";
import { NO_PRIORITY_VALUE, priorityOptionsFrom, productOptionsFrom, toFilterList, useGlobalFilters } from "@lib/filters";

/** The header's global Product/Priority selects, whose option lists come from the overview's own `options`. */
function GlobalFilterSelects({ overview }: { overview: Overview | undefined }) {
  const { product, priority, setFilter } = useGlobalFilters();

  const productOptions = productOptionsFrom(overview?.options.products);
  const priorityOptions = priorityOptionsFrom(overview?.options.priorities);

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
      <FilterSelect value={product ?? "all"} onChange={(v) => setFilter("products", v === "all" ? "" : v)}>
        <MenuItem value="all">All Products</MenuItem>
        {productOptions.map((p) => (
          <MenuItem key={p.value} value={p.value}>
            {p.label}
          </MenuItem>
        ))}
      </FilterSelect>

      <FilterSelect value={priority ?? "all"} onChange={(v) => setFilter("priorities", v === "all" ? "" : v)}>
        <MenuItem value="all">All Priorities</MenuItem>
        {priorityOptions.map((p) => (
          <MenuItem key={p.value} value={p.value}>
            {p.label}
          </MenuItem>
        ))}
        <MenuItem value={NO_PRIORITY_VALUE}>No priority</MenuItem>
      </FilterSelect>
    </Box>
  );
}

/** The time of the last sync of the dashboard's data, as relative text. */
function SyncedAt({ lastSyncedOn }: { lastSyncedOn: string | null | undefined }) {
  return (
    <Box component="span" sx={{ fontSize: 12, color: "var(--sla-fg3)", whiteSpace: "nowrap" }}>
      {lastSyncedOn ? (
        <>
          Synced <RelativeTime iso={lastSyncedOn} />
        </>
      ) : (
        "Not synced yet"
      )}
    </Box>
  );
}

/** The WSO2 pulse mark shown in the top nav bar. */
function Logo() {
  return <Box component="img" src="/wso2-pulse.svg" alt="WSO2" sx={{ height: 34, width: 34, display: "block" }} />;
}

/** The signed-in app frame: top nav with global product/priority filters, routed content below. */
export default function AppShell({ children }: { children?: ReactNode }) {
  return (
    <FetchProgressProvider>
      <AppShellContent>{children}</AppShellContent>
    </FetchProgressProvider>
  );
}

function AppShellContent({ children }: { children?: ReactNode }) {
  const progressActive = useFetchProgressActive();
  const onIssuesPage = useMatch("/issues");
  const { product, priority } = useGlobalFilters();
  // Off /issues this is the dashboard's own filtered overview (same query
  // key, so one request); on /issues, whose dropdowns own the filter keys, it
  // is the unfiltered overview that page also reads.
  const { data: overview } = useOverview(
    onIssuesPage ? {} : { products: toFilterList(product), priorities: toFilterList(priority) },
  );

  return (
    // No bgcolor here — Oxygen UI's MuiCssBaseline override paints the
    // Acrylic radial-gradient body backdrop (see theme/global.css); an
    // opaque background on this wrapper would hide it completely.
    <Box sx={{ minHeight: "100vh", color: "var(--sla-fg)" }}>
      <FetchProgressBar active={progressActive} />
      <Box
        component="header"
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          borderBottom: "1px solid var(--sla-border)",
          bgcolor: "var(--sla-card)",
          backdropFilter: "var(--sla-blur) saturate(150%)",
          WebkitBackdropFilter: "var(--sla-blur) saturate(150%)",
        }}
      >
        <Box
          sx={{
            mx: "auto",
            maxWidth: 1480,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "20px",
            px: "28px",
            py: "14px",
          }}
        >
          <Box sx={{ mr: "auto", display: "flex", alignItems: "center", gap: 1.5 }}>
            <Logo />
            <Box>
              <Box sx={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.01em" }}>Git Internals Dashboard</Box>
              <Box sx={{ fontSize: 12, color: "var(--sla-fg3)" }}>
                Product issues raised by CS: SLA status
              </Box>
            </Box>
          </Box>

          {onIssuesPage ? <IssueSearchBox /> : <GlobalFilterSelects overview={overview} />}

          <Box sx={{ display: "flex", alignItems: "center", gap: "10px", pl: 1 }}>
            <SyncedAt lastSyncedOn={overview?.lastSyncedOn} />
            <UserProfile />
          </Box>
        </Box>
      </Box>

      <Box component="main" sx={{ mx: "auto", maxWidth: 1480, px: "28px", pb: "60px", pt: 3 }}>
        {children ?? <Outlet />}
      </Box>
    </Box>
  );
}
