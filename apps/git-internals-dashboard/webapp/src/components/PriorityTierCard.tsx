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

import type { MouseEvent } from "react";
import { Box } from "@mui/material";
import type { ByPriorityRow, PriorityTier, SlaBucket, SlaClock } from "@api/types";
import { bucketLabel, fmtBudget, SLA_CLOCK_LABEL, tintOf } from "@lib/sla";
import { acrylicSurfaceSx } from "@lib/surfaces";

const MONO = "var(--font-mono)";

const CLOCKS: SlaClock[] = ["acknowledgement", "resolution"];

const STATS: { bucket: SlaBucket; color: string }[] = [
  { bucket: "violated", color: "var(--sla-violated)" },
  { bucket: "atRisk", color: "var(--sla-at-risk)" },
  { bucket: "onTrack", color: "var(--sla-ok)" },
];

interface PriorityTierCardProps {
  tier: PriorityTier;
  /** This tier's counts; missing when the API returned none for it. */
  row: ByPriorityRow | undefined;
  /** The tier's colour, from its position in the API's tier list. */
  color: string;
  focused: boolean;
  dim: boolean;
  onFocusToggle: () => void;
  onDrill: (bucket: SlaBucket, clock: SlaClock) => void;
}

/** One priority tier's SLA breakdown card, on the dashboard's priority-breakdown grid. */
export function PriorityTierCard({ tier, row, color, focused, dim, onFocusToggle, onDrill }: PriorityTierCardProps) {
  // Stops the click from also toggling this card's focus state.
  const drill = (bucket: SlaBucket, clock: SlaClock) => (e: MouseEvent) => {
    e.stopPropagation();
    onDrill(bucket, clock);
  };

  return (
    <Box
      sx={{
        ...acrylicSurfaceSx,
        borderRadius: "16px",
        px: "17px",
        pb: "15px",
        pt: 2,
        transition: "opacity 0.15s",
        border: `1px solid ${focused ? color : "var(--sla-border)"}`,
        borderTopWidth: 4,
        borderTopColor: color,
        borderTopStyle: "solid",
        boxShadow: focused ? `0 1px 2px rgba(17,24,39,.06), 0 0 0 1px ${color}` : "0 1px 2px rgba(17,24,39,.04)",
        opacity: dim ? 0.5 : 1,
      }}
    >
      {/* A native button, not the whole (non-focusable) card: the card also
          contains the drill-down buttons below, and a button cannot itself
          contain nested interactive controls. */}
      <Box
        component="button"
        type="button"
        onClick={onFocusToggle}
        aria-pressed={focused}
        aria-label={`Toggle focus on ${tier.priority}`}
        sx={{
          display: "flex",
          width: "100%",
          alignItems: "center",
          justifyContent: "space-between",
          background: "none",
          border: "none",
          p: 0,
          m: 0,
          font: "inherit",
          color: "inherit",
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {/* White text: deliberate exception — the palette rotates through
              many accent hues, so no single contrastText token applies. */}
          <Box component="span" sx={{ borderRadius: "7px", px: 1, py: "5px", fontSize: 13, fontWeight: 700, lineHeight: 1, color: "#fff", fontFamily: MONO, bgcolor: color }}>
            {tier.priority}
          </Box>
          <Box sx={{ lineHeight: 1.15 }}>
            <Box sx={{ fontSize: 11, lineHeight: 1.3, color: "var(--sla-no-sla)", fontFamily: MONO }}>
              Ack {fmtBudget(tier.acknowledgement?.budgetSeconds)} · Res {fmtBudget(tier.resolution?.budgetSeconds)}
            </Box>
          </Box>
        </Box>
        {focused && (
          <Box component="span" sx={{ borderRadius: "5px", px: "7px", py: "3px", fontSize: 9, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", bgcolor: tintOf(color), color }}>
            Focused
          </Box>
        )}
      </Box>

      {CLOCKS.map((clock) => {
        const target = tier[clock];
        const counts = row?.sla[clock];
        return (
          <Box key={clock} sx={{ mt: "14px" }}>
            <Box sx={{ mb: 0.75, fontSize: 11, fontWeight: 600, color: "var(--sla-fg3)" }}>{SLA_CLOCK_LABEL[clock]}</Box>
            {target == null ? (
              <Box sx={{ fontSize: 12, color: "var(--sla-fg3)" }}>No {clock} SLA</Box>
            ) : (
              <>
                <Box sx={{ display: "flex", gap: "16px" }}>
                  {STATS.map((st) => {
                    const n = counts?.[st.bucket] ?? 0;
                    return (
                      <Box
                        key={st.bucket}
                        component="button"
                        type="button"
                        onClick={drill(st.bucket, clock)}
                        aria-label={`${tier.priority} ${clock} ${bucketLabel(st.bucket, clock).toLowerCase()}`}
                        sx={{ background: "none", border: "none", cursor: "pointer", p: 0, textAlign: "left", transition: "opacity 0.15s", "&:hover": { opacity: 0.6 } }}
                      >
                        <Box sx={{ lineHeight: 1, fontFamily: MONO, fontSize: 22, fontWeight: 600, color: n > 0 ? st.color : "var(--sla-fg3)" }}>{n}</Box>
                        <Box sx={{ mt: 0.5, fontSize: 11, fontWeight: 500, color: "var(--sla-fg3)" }}>{bucketLabel(st.bucket, clock)}</Box>
                      </Box>
                    );
                  })}
                </Box>
                <Box sx={{ mt: 1, display: "flex", height: 6, overflow: "hidden", borderRadius: "6px", bgcolor: "var(--sla-surface-track)" }}>
                  {STATS.map((st) => (
                    <Box key={st.bucket} sx={{ width: `${((counts?.[st.bucket] ?? 0) / Math.max(1, row?.open ?? 0)) * 100}%`, bgcolor: st.color }} />
                  ))}
                </Box>
              </>
            )}
          </Box>
        );
      })}

      <Box sx={{ mt: 1.25, fontSize: 11, color: "var(--sla-fg3)" }}>
        <span>{row?.open ?? 0} open</span>
      </Box>
    </Box>
  );
}
