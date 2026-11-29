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
import type { ByProductRow, SlaBucket, SlaClock } from "@api/types";
import { productLabel } from "@lib/filters";
import { bucketLabel, SLA_CLOCK_LABEL } from "@lib/sla";
import { acrylicSurfaceSx } from "@lib/surfaces";

const MONO = "var(--font-mono)";

interface ProjectCardProps {
  product: ByProductRow;
  focused: boolean;
  dim: boolean;
  onFocus: () => void;
  /** Drills to the items behind a count; no bucket means every open item of the product. */
  onDrill: (target?: { bucket: SlaBucket; clock: SlaClock }) => void;
}

const CLOCKS: SlaClock[] = ["acknowledgement", "resolution"];

const STATS: { bucket: SlaBucket; color: string }[] = [
  { bucket: "violated", color: "var(--sla-violated)" },
  { bucket: "atRisk", color: "var(--sla-at-risk)" },
  { bucket: "onTrack", color: "var(--sla-ok)" },
];

interface StatCellProps {
  label: string;
  ariaLabel: string;
  value: number;
  color: string;
  hoverBorder: string;
  onClick: (e: MouseEvent) => void;
}

/** One clickable violated/at-risk/on-track stat button on a ProjectCard. */
function StatCell({ label, ariaLabel, value, color, hoverBorder, onClick }: StatCellProps) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      sx={{
        borderRadius: "9px",
        border: "1px solid var(--sla-border-soft)",
        bgcolor: "color-mix(in srgb, var(--sla-fg) 4%, transparent)",
        px: 1,
        py: 1.25,
        textAlign: "center",
        transition: "background-color 0.15s",
        cursor: "pointer",
        "&:hover": { bgcolor: "color-mix(in srgb, var(--sla-fg) 8%, transparent)", borderColor: hoverBorder },
      }}
    >
      <Box sx={{ lineHeight: 1, fontFamily: MONO, fontSize: 24, fontWeight: 600, color }}>{value}</Box>
      <Box sx={{ mt: 0.75, fontSize: 10.5, fontWeight: 500, color: "var(--sla-fg3)" }}>{label}</Box>
    </Box>
  );
}

/** One product's SLA summary card, on the dashboard's per-product comparison grid. */
export function ProjectCard({ product, focused, dim, onFocus, onDrill }: ProjectCardProps) {
  // Stops the click from also toggling this card's focus state.
  const drill = (target?: { bucket: SlaBucket; clock: SlaClock }) => (e: MouseEvent) => {
    e.stopPropagation();
    onDrill(target);
  };
  const name = productLabel(product);

  const borderColor = focused
    ? "var(--sla-primary)"
    : product.worst
      ? "color-mix(in srgb, var(--sla-violated) 35%, transparent)"
      : "var(--sla-border)";
  const boxShadow = focused
    ? "0 1px 2px rgba(17,24,39,.06), 0 0 0 1px var(--sla-primary)"
    : product.worst
      ? "0 1px 2px rgba(220,43,43,.10), 0 0 0 1px color-mix(in srgb, var(--sla-violated) 35%, transparent)"
      : "0 1px 2px rgba(17,24,39,.04)";

  return (
    <Box
      sx={{
        ...acrylicSurfaceSx,
        borderRadius: "14px",
        px: 2,
        pb: 0.25,
        pt: 2,
        transition: "opacity 0.15s",
        border: `1px solid ${borderColor}`,
        boxShadow,
        opacity: dim ? 0.5 : 1,
      }}
    >
      {/* A native button, not the whole (non-focusable) card: the card also
          contains the drill-down buttons below, and a button cannot itself
          contain nested interactive controls. */}
      <Box
        component="button"
        type="button"
        onClick={onFocus}
        title="Focus this product"
        aria-pressed={focused}
        aria-label={`Focus product ${name}`}
        sx={{
          display: "flex",
          width: "100%",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "10px",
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
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ fontSize: 14.5, fontWeight: 600, letterSpacing: "-0.01em" }}>{name}</Box>
          <Box
            sx={{
              mt: 0.25,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 11,
              fontWeight: 500,
              color: "var(--sla-no-sla)",
              fontFamily: MONO,
            }}
          >
            {product.owner}/{product.repository}
          </Box>
        </Box>
        {focused ? (
          <Box
            component="span"
            sx={{
              flexShrink: 0,
              borderRadius: "6px",
              bgcolor: "color-mix(in srgb, var(--sla-primary) 14%, transparent)",
              px: 1,
              py: 0.5,
              fontSize: 10,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--sla-primary)",
            }}
          >
            Focused
          </Box>
        ) : product.worst ? (
          <Box
            component="span"
            sx={{
              flexShrink: 0,
              borderRadius: "6px",
              bgcolor: "var(--sla-violated-tint)",
              px: 1,
              py: 0.5,
              fontSize: 10,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--sla-violated)",
            }}
          >
            Worst
          </Box>
        ) : null}
      </Box>

      {CLOCKS.map((clock) => (
        <Box key={clock} sx={{ mt: 1.75 }}>
          <Box sx={{ mb: 0.75, fontSize: 11, fontWeight: 600, color: "var(--sla-fg3)" }}>{SLA_CLOCK_LABEL[clock]}</Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
            {STATS.map((st) => (
              <StatCell
                key={st.bucket}
                label={bucketLabel(st.bucket, clock)}
                ariaLabel={`${SLA_CLOCK_LABEL[clock]} ${bucketLabel(st.bucket, clock).toLowerCase()} for ${name}`}
                value={product.sla[clock][st.bucket]}
                color={st.color}
                hoverBorder={st.color}
                onClick={drill({ bucket: st.bucket, clock })}
              />
            ))}
          </Box>
        </Box>
      ))}

      <Box sx={{ mt: 1.5, display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--sla-border-soft)", px: 0.125, py: 1.5 }}>
        <Box
          component="button"
          type="button"
          onClick={drill()}
          sx={{ fontSize: 12, color: "var(--sla-fg2)", transition: "color 0.15s", background: "none", border: "none", cursor: "pointer", p: 0, "&:hover": { color: "var(--sla-fg)" } }}
        >
          Open{" "}
          <Box component="b" sx={{ fontWeight: 600, color: "var(--sla-fg)", fontFamily: MONO }}>
            {product.open}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
