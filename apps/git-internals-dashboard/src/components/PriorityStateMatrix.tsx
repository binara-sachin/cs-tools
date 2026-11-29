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
import type { ByPriorityRow, PriorityTier, SlaBucket, SlaClock, SlaCounts } from "@api/types";
import { priorityFilterValue } from "@lib/filters";
import { tierLabel } from "@lib/palette";
import { bucketLabel } from "@lib/sla";
import { acrylicSurfaceSx } from "@lib/surfaces";

const MONO = "var(--font-mono)";

// column bucket -> hex color. Literal hex (not a CSS var) is required here:
// `rgba()` below parses it for the heat-map alpha blend, which `var(--sla-*)`
// strings can't do. Kept in sync with the AcrylicPurpleTheme values in
// theme/global.css (error/warning/success/disabled text). The first
// RUNNING_COL_COUNT columns are those whose clock is running, the group this
// widget borders and titles below; the paused column (waiting on the other side,
// clock stopped) sits outside that group, separated by a gutter, in a
// neutral colour.
const COLS: { bucket: Extract<SlaBucket, "violated" | "atRisk" | "onTrack" | "paused">; hex: string }[] = [
  { bucket: "violated", hex: "#d32f2f" },
  { bucket: "atRisk", hex: "#ed6c02" },
  { bucket: "onTrack", hex: "#2e7d32" },
  { bucket: "paused", hex: "#8a8f98" },
];

const RUNNING_COL_COUNT = 3;

/** Converts a "#rrggbb" hex color plus alpha into an `rgba(...)` string. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ---------------------------------------------------------------------------
// Grid layout
//
// Column tracks (1-based grid lines):
//   1      priority badge (+ trailing space before the group)
//   2      product group inner pad (left)   ─┐
//   3–5    violated / at risk / on track     │ bordered group
//   6      product group inner pad (right)  ─┘
//   7      paused
//   8      total
//
// The two pad tracks give the tiles breathing room inside the border (pad +
// column gap); the paused column sits right after, one ordinary column-gap clear
// of the border. Using real tracks instead of negative margins keeps every
// distance deterministic and lets clicks on the tiles work unaffected.
// ---------------------------------------------------------------------------
const GAP_PX = 6;
const GROUP_PAD_PX = 2; // + GAP_PX = 8px between border and tiles on every side
const BADGE_WIDTH_PX = 88;
const LABEL_TRACK_PX = 94; // badge + 6px extra space before the group

const GRID_COLUMNS = [
  `${LABEL_TRACK_PX}px`,
  `${GROUP_PAD_PX}px`,
  `repeat(${RUNNING_COL_COUNT}, minmax(0, 1fr))`,
  `${GROUP_PAD_PX}px`,
  "minmax(0, 1fr)",
  "58px",
].join(" ");

const LABEL_COL = 1;
const GROUP_COL_START = 2; // left pad track
const GROUP_COL_END = 7; // exclusive: line after the right pad track
const FIRST_PRODUCT_COL = 3;
const PAUSED_COL = 7;
const TOTAL_COL = 8;

/** Grid column for the i-th entry of COLS. */
function colFor(i: number): number {
  return i < RUNNING_COL_COUNT ? FIRST_PRODUCT_COL + i : PAUSED_COL + (i - RUNNING_COL_COUNT);
}

// Grid rows, referenced explicitly (rather than left to auto-flow) so the
// group border can span every row without the auto-placement algorithm
// routing other cells around it. A trailing pad row gives the border the same
// inner spacing at the bottom as it has on the sides.
const TITLE_ROW = 1;
const HEADER_ROW = 2;

// Border matches the "Clock running" title's own color (at reduced
// opacity, so the outline reads as subtle rather than a hard rule), so the
// label and the outline it captions read as one visual unit.
const GROUP_BORDER = "1px solid color-mix(in srgb, var(--sla-fg3) 25%, transparent)";
const GROUP_FILL = "color-mix(in srgb, var(--sla-fg3) 4%, transparent)";

interface MatrixProps {
  tiers: PriorityTier[];
  rows: ByPriorityRow[];
  clock: SlaClock;
  /** A tier's colour, from its position in the API's tier list. */
  colorOf: (priority: string | null) => string;
  /** No bucket drills to every open item of the row; no priority drills across all rows. */
  onDrill: (bucket?: SlaBucket, priority?: string) => void;
}

interface MatrixRowData {
  key: string;
  priority: string | null;
  counts: SlaCounts | undefined;
  open: number;
}

const COUNT_KEYS = ["violated", "atRisk", "onTrack", "paused"] as const;

/** Priority × SLA bucket heat-map grid for one clock, each cell drillable into its filtered item list. */
export function PriorityStateMatrix({ tiers, rows, clock, colorOf, onDrill }: MatrixProps) {
  // One row per tier in the API's order, then "No priority"; a row the API
  // returned no counts for shows zeros.
  const byPriority = new Map(rows.map((r): [string | null, ByPriorityRow] => [r.priority, r]));
  const data: MatrixRowData[] = [...tiers.map((t) => t.priority), null].map((priority) => {
    const r = byPriority.get(priority);
    return { key: priorityFilterValue(priority), priority, counts: r?.sla[clock], open: r?.open ?? 0 };
  });
  const cell = (r: MatrixRowData, bucket: (typeof COUNT_KEYS)[number]) => r.counts?.[bucket] ?? 0;

  const totals = Object.fromEntries(COUNT_KEYS.map((k) => [k, data.reduce((sum, r) => sum + cell(r, k), 0)])) as Record<
    (typeof COUNT_KEYS)[number],
    number
  >;
  const grandTotal = data.reduce((sum, r) => sum + r.open, 0);

  // Per-column max across the priority rows drives the heat-map intensity.
  const colMax = Object.fromEntries(COLS.map((c) => [c.bucket, Math.max(1, ...data.map((r) => cell(r, c.bucket)))])) as Record<
    (typeof COUNT_KEYS)[number],
    number
  >;

  const allRow = HEADER_ROW + 1 + data.length;
  const padRow = allRow + 1;

  return (
    <Box sx={{ ...acrylicSurfaceSx, borderRadius: "16px", border: "1px solid var(--sla-border)", px: "22px", py: 2.5, boxShadow: "0 1px 2px rgba(17,24,39,.04)" }}>
      <Box component="h2" sx={{ m: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.2, letterSpacing: "-0.01em" }}>
        Priority × SLA state
      </Box>
      <Box sx={{ mb: 2, mt: 0.25, fontSize: 12.5, color: "var(--sla-fg3)" }}>
        Where the load sits, on the {clock} clock. Darker cell = more issues.
      </Box>

      <Box
        sx={{
          display: "grid",
          alignItems: "center",
          gap: `${GAP_PX}px`,
          gridTemplateColumns: GRID_COLUMNS,
          gridTemplateRows: `repeat(${allRow}, auto) ${GROUP_PAD_PX}px`,
        }}
      >
        {/* Border + faint fill around the running-clock trio (violated / at
            risk / on track). `alignSelf: stretch` is essential: the grid
            centers items vertically, and an empty box that isn't stretched
            collapses to a zero-height line through the middle row. Purely
            visual, so clicks fall through to the tiles it sits behind. */}
        <Box
          aria-hidden
          sx={{
            gridColumn: `${GROUP_COL_START} / ${GROUP_COL_END}`,
            gridRow: `${TITLE_ROW} / ${padRow + 1}`,
            alignSelf: "stretch",
            justifySelf: "stretch",
            pointerEvents: "none",
            border: GROUP_BORDER,
            backgroundColor: GROUP_FILL,
            borderRadius: "12px",
          }}
        />

        {/* running-clock group title */}
        <Box
          sx={{
            gridColumn: `${FIRST_PRODUCT_COL} / ${FIRST_PRODUCT_COL + RUNNING_COL_COUNT}`,
            gridRow: TITLE_ROW,
            pt: "8px",
            textAlign: "center",
            fontSize: 10.5,
            fontWeight: 600,
            lineHeight: 1.2,
            color: "var(--sla-fg3)",
          }}
        >
          Clock running
        </Box>

        {/* header row */}
        {COLS.map((c, i) => (
          <Box key={c.bucket} sx={{ gridColumn: colFor(i), gridRow: HEADER_ROW, textAlign: "center", fontSize: 10.5, fontWeight: 600, lineHeight: 1.2, color: "var(--sla-fg3)" }}>
            {bucketLabel(c.bucket, clock)}
          </Box>
        ))}
        <Box sx={{ gridColumn: TOTAL_COL, gridRow: HEADER_ROW, textAlign: "center", fontSize: 10.5, fontWeight: 600, lineHeight: 1.2, color: "var(--sla-fg2)" }}>Total</Box>

        {/* priority rows */}
        {data.map((row, i) => (
          <Row
            key={row.key}
            row={row}
            clock={clock}
            color={colorOf(row.priority)}
            colMax={colMax}
            onDrill={onDrill}
            gridRow={HEADER_ROW + 1 + i}
          />
        ))}

        {/* All row */}
        <Box sx={{ gridColumn: LABEL_COL, gridRow: allRow, width: BADGE_WIDTH_PX, justifySelf: "start", pt: 0.5, textAlign: "center", fontSize: 10.5, fontWeight: 600, lineHeight: 1, color: "var(--sla-fg3)" }}>All</Box>
        {COLS.map((c, i) => {
          const n = totals[c.bucket];
          return (
            <Box
              key={c.bucket}
              component="button"
              type="button"
              onClick={() => onDrill(c.bucket)}
              aria-label={`All ${bucketLabel(c.bucket, clock).toLowerCase()}`}
              sx={{
                gridColumn: colFor(i),
                gridRow: allRow,
                pt: 0.5,
                textAlign: "center",
                lineHeight: 1,
                transition: "opacity 0.15s",
                fontFamily: MONO,
                fontSize: 14,
                fontWeight: 600,
                color: n > 0 ? c.hex : "var(--sla-fg3)",
                background: "none",
                border: "none",
                cursor: "pointer",
                "&:hover": { opacity: 0.6 },
              }}
            >
              {n}
            </Box>
          );
        })}
        <Box
          component="button"
          type="button"
          onClick={() => onDrill()}
          aria-label="All open"
          sx={{ gridColumn: TOTAL_COL, gridRow: allRow, pt: 0.5, textAlign: "center", lineHeight: 1, color: "var(--sla-fg)", transition: "opacity 0.15s", fontFamily: MONO, fontSize: 14, fontWeight: 600, background: "none", border: "none", cursor: "pointer", "&:hover": { opacity: 0.6 } }}
        >
          {grandTotal}
        </Box>
      </Box>
    </Box>
  );
}

/** One priority tier's row of heat-mapped, drillable outcome cells. */
function Row({
  row,
  clock,
  color,
  colMax,
  onDrill,
  gridRow,
}: {
  row: MatrixRowData;
  clock: SlaClock;
  color: string;
  colMax: Record<(typeof COUNT_KEYS)[number], number>;
  onDrill: (bucket?: SlaBucket, priority?: string) => void;
  gridRow: number;
}) {
  const label = tierLabel(row.priority);
  return (
    <>
      {/* White text is a deliberate exception: the badge's background
          rotates through the tier palette, and no single Oxygen UI
          contrastText token covers every hue. A neutral (no priority or
          past-the-palette) tile has the weakest contrast. */}
      <Box
        component="span"
        title={label}
        sx={{
          gridColumn: LABEL_COL,
          gridRow,
          width: BADGE_WIDTH_PX,
          justifySelf: "start",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          borderRadius: "6px",
          px: 0.5,
          py: 0.75,
          textAlign: "center",
          fontSize: 12,
          fontWeight: 700,
          lineHeight: 1,
          color: "#fff",
          fontFamily: MONO,
          bgcolor: color,
        }}
      >
        {label}
      </Box>
      {COLS.map((c, i) => {
        const n = row.counts?.[c.bucket] ?? 0;
        const a = n > 0 ? 0.1 + 0.55 * (n / colMax[c.bucket]) : 0;
        return (
          <Box
            key={c.bucket}
            component="button"
            type="button"
            onClick={() => onDrill(c.bucket, row.key)}
            aria-label={`${label} ${bucketLabel(c.bucket, clock).toLowerCase()}`}
            sx={{
              gridColumn: colFor(i),
              gridRow,
              borderRadius: "8px",
              py: "11px",
              textAlign: "center",
              lineHeight: 1,
              transition: "opacity 0.15s",
              fontFamily: MONO,
              fontSize: 15,
              fontWeight: 600,
              background: n > 0 ? rgba(c.hex, a) : "var(--sla-surface-muted)",
              color: n > 0 ? c.hex : "var(--sla-fg3)",
              border: "none",
              cursor: "pointer",
              "&:hover": { opacity: 0.7 },
            }}
          >
            {n}
          </Box>
        );
      })}
      <Box
        component="button"
        type="button"
        onClick={() => onDrill(undefined, row.key)}
        aria-label={`${label} open`}
        sx={{ gridColumn: TOTAL_COL, gridRow, textAlign: "center", lineHeight: 1, color: "var(--sla-fg)", transition: "opacity 0.15s", fontFamily: MONO, fontSize: 15, fontWeight: 600, background: "none", border: "none", cursor: "pointer", "&:hover": { opacity: 0.6 } }}
      >
        {row.open}
      </Box>
    </>
  );
}
