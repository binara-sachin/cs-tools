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

import { Box } from "@mui/material";
import type { ByProductRow, SlaBucket, SlaClock } from "@api/types";
import { productFilterValue, productLabel } from "@lib/filters";
import { bucketLabel } from "@lib/sla";
import { acrylicSurfaceSx } from "@lib/surfaces";

const MONO = "var(--font-mono)";

const COLUMNS = "minmax(0, 1.6fr) repeat(4, 64px) minmax(120px, 0.8fr)";

const STATS: { bucket: Extract<SlaBucket, "violated" | "atRisk" | "onTrack">; color: string }[] = [
  { bucket: "violated", color: "var(--sla-violated)" },
  { bucket: "atRisk", color: "var(--sla-at-risk)" },
  { bucket: "onTrack", color: "var(--sla-ok)" },
];

interface ProductTableProps {
  products: ByProductRow[];
  /** The header's Product filter value: that row is emphasised and the others dimmed. */
  activeProduct?: string;
  /** Toggles the header Product filter. */
  onFocus: (value: string) => void;
  /** Drills to the items behind a count; no bucket means every open item of the product. */
  onDrill: (value: string, target?: { bucket: SlaBucket; clock: SlaClock }) => void;
}

/** Worst first: resolution violated, then at risk, both descending, then by name. */
function worstFirst(a: ByProductRow, b: ByProductRow): number {
  return (
    b.sla.resolution.violated - a.sla.resolution.violated ||
    b.sla.resolution.atRisk - a.sla.resolution.atRisk ||
    productLabel(a).localeCompare(productLabel(b))
  );
}

/** A drill count: always a button, muted at zero. */
function DrillCount({ n, label, color, onClick }: { n: number; label: string; color?: string; onClick: () => void }) {
  return (
    <Box
      component="button"
      type="button"
      aria-label={label}
      onClick={onClick}
      sx={{
        background: "none",
        border: "none",
        p: "4px 0",
        textAlign: "center",
        fontFamily: MONO,
        fontSize: 14,
        fontWeight: 600,
        cursor: "pointer",
        color: n === 0 ? "var(--sla-fg3)" : (color ?? "var(--sla-fg)"),
        "&:hover": { opacity: 0.6 },
        "&:focus-visible": { outline: "2px solid var(--sla-primary)", outlineOffset: -2, borderRadius: "6px" },
      }}
    >
      {n}
    </Box>
  );
}

/** The product breakdown: one compact row per product, worst first, each count drillable. */
export function ProductTable({ products, activeProduct, onFocus, onDrill }: ProductTableProps) {
  const sorted = [...products].sort(worstFirst);
  return (
    <Box sx={{ ...acrylicSurfaceSx, overflow: "hidden", borderRadius: "16px", border: "1px solid var(--sla-border)", boxShadow: "0 1px 2px rgba(17,24,39,.04)" }}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: COLUMNS,
          alignItems: "center",
          borderBottom: "1px solid var(--sla-border-soft)",
          bgcolor: "var(--sla-surface-muted)",
          px: "22px",
          py: 1.25,
          fontSize: 11,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: "0.05em",
          color: "var(--sla-fg3)",
          textAlign: "center",
        }}
      >
        <Box component="span" sx={{ textAlign: "left" }}>Product</Box>
        {STATS.map((st) => (
          <span key={st.bucket}>{bucketLabel(st.bucket, "resolution")}</span>
        ))}
        <span>Open</span>
        <span />
      </Box>

      {sorted.map((p) => {
        const value = productFilterValue(p);
        const name = productLabel(p);
        const focused = activeProduct === value;
        const dim = activeProduct !== undefined && !focused;
        const ackOverdue = p.sla.acknowledgement.violated;
        return (
          <Box
            key={`${p.owner}/${p.repository}`}
            sx={{
              display: "grid",
              gridTemplateColumns: COLUMNS,
              alignItems: "center",
              px: "22px",
              py: "6px",
              borderBottom: "1px solid var(--sla-border-soft)",
              "&:last-of-type": { borderBottom: "none" },
              opacity: dim ? 0.5 : 1,
              transition: "opacity 0.15s",
              bgcolor: focused ? "color-mix(in srgb, var(--sla-primary) 10%, transparent)" : "transparent",
              boxShadow: focused ? "inset 0 0 0 1px var(--sla-primary)" : "none",
            }}
          >
            {/* A native button for the name only: the row also holds the drill buttons, and a button cannot contain them. */}
            <Box
              component="button"
              type="button"
              onClick={() => onFocus(value)}
              title="Focus this product"
              aria-pressed={focused}
              aria-label={`Focus product ${name}`}
              sx={{ minWidth: 0, background: "none", border: "none", p: 0, font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", "&:focus-visible": { outline: "2px solid var(--sla-primary)", outlineOffset: 2, borderRadius: "4px" } }}
            >
              <Box sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13.5, fontWeight: 600, letterSpacing: "-0.01em" }}>{name}</Box>
              <Box sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 11, color: "var(--sla-fg3)", fontFamily: MONO }}>
                {p.owner}/{p.repository}
              </Box>
            </Box>
            {STATS.map((st) => (
              <DrillCount
                key={st.bucket}
                n={p.sla.resolution[st.bucket]}
                label={`Resolution ${bucketLabel(st.bucket, "resolution").toLowerCase()} for ${name}`}
                color={st.color}
                onClick={() => onDrill(value, { bucket: st.bucket, clock: "resolution" })}
              />
            ))}
            <DrillCount n={p.open} label={`Open for ${name}`} onClick={() => onDrill(value)} />
            <Box sx={{ textAlign: "right" }}>
              {ackOverdue > 0 && (
                <Box
                  component="button"
                  type="button"
                  aria-label={`Acknowledgement overdue for ${name}`}
                  onClick={() => onDrill(value, { bucket: "violated", clock: "acknowledgement" })}
                  sx={{ background: "var(--sla-violated-tint)", border: "none", borderRadius: "6px", px: 1, py: "3px", fontSize: 11.5, fontWeight: 600, color: "var(--sla-violated)", cursor: "pointer", "&:hover": { opacity: 0.7 } }}
                >
                  Ack overdue {ackOverdue}
                </Box>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
