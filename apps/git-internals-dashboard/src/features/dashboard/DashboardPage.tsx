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

import { useNavigate, useSearchParams } from "react-router";
import { Box, Skeleton } from "@mui/material";
import { useOverview } from "@api/hooks";
import type { ItemBucket, SlaBucket, SlaClock } from "@api/types";
import { ErrorState } from "@components/ErrorState";
import { StaleDataAlert } from "@components/StaleDataAlert";
import { errorMessage } from "@lib/apiError";
import { useReportFetchProgress } from "@lib/fetchProgress";
import {
  CLOCK_BUCKETS_KEY,
  productFilterValue,
  productLabel,
  SCOPE_BUCKETS,
  toFilterList,
  useClock,
  useGlobalFilters,
} from "@lib/filters";
import { makeTierColorOf, NEUTRAL_TIER_COLOR, NO_PRIORITY_LABEL } from "@lib/palette";
import { SLA_CLOCK_LABEL } from "@lib/sla";
import { HeroCard } from "@components/HeroCard";
import { ProjectCard } from "@components/ProjectCard";
import { PriorityTierCard } from "@components/PriorityTierCard";
import { PriorityStateMatrix } from "@components/PriorityStateMatrix";
import { Segmented } from "@components/Segmented";
import { TimeseriesChart } from "@components/TimeseriesChart";
import { VolumePanel } from "@components/VolumePanel";
import { AttentionSet } from "@components/AttentionSet";
import { acrylicSurfaceSx } from "@lib/surfaces";

const CLOCKS: SlaClock[] = ["acknowledgement", "resolution"];

interface DrillOptions {
  bucket?: ItemBucket;
  clock?: SlaClock;
  /** A `products` filter value; undefined inherits the current filter, null clears it. */
  product?: string | null;
  /** A `priorities` filter value; undefined inherits the current filter, null clears it. */
  priority?: string | null;
}

// product/priority are global filters: a string sets, null clears, undefined
// inherits the current filter.
//
// An SLA bucket maps onto the items page's per-clock SLA dropdown
// (acknowledgementBuckets / resolutionBuckets) as a ticked option, which is
// exact. A bucket with no dropdown equivalent (productSide, attention,
// untracked) is carried across as `bucket`, which the items page then shows as
// a removable scope chip.
function buildDrillUrl(opts: DrillOptions, currentSearch: string): string {
  const base = new URLSearchParams(currentSearch);
  const next = new URLSearchParams();
  const resolve = (key: "products" | "priorities", value: string | null | undefined) => {
    const v = value === undefined ? base.get(key) : value;
    if (v) next.set(key, v);
  };
  resolve("products", opts.product);
  resolve("priorities", opts.priority);

  if (opts.bucket !== undefined) {
    if ((SCOPE_BUCKETS as ItemBucket[]).includes(opts.bucket)) next.set("bucket", opts.bucket);
    else if (opts.clock) next.append(CLOCK_BUCKETS_KEY[opts.clock], opts.bucket);
  }
  const search = next.toString();
  return search ? `/issues?${search}` : "/issues";
}

const sectionLabelSx = { px: "2px", fontSize: 11, fontWeight: 600, textTransform: "uppercase" as const, letterSpacing: "0.1em", color: "var(--sla-fg3)" };

const heroGroupSx = { display: "grid", gap: 1.75, gridTemplateColumns: "1fr 1fr" };

/** The SLA overview page: hero metrics, per-product/priority breakdowns, trends, and volume. */
export default function DashboardPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const { product, priority, setFilter } = useGlobalFilters();
  const [clock, setClock] = useClock();

  const { data: overview, isLoading, isPlaceholderData, isError, error, errorUpdatedAt, refetch } = useOverview({
    products: toFilterList(product),
    priorities: toFilterList(priority),
  });
  useReportFetchProgress(isPlaceholderData);

  // Navigates to /issues, pre-filtered to the bucket plus any product/priority override.
  const drill = (opts: DrillOptions = {}) => {
    void navigate(buildDrillUrl(opts, params.toString()));
  };

  if (isError && !overview) {
    return <ErrorState message={errorMessage(error, "Failed to load the dashboard")} onRetry={() => void refetch()} />;
  }

  if (isLoading || !overview) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {/* Hero attention bar: two clock groups + the product-side tile */}
        <Box sx={{ display: "grid", gap: "18px", gridTemplateColumns: { lg: "1fr 1fr .5fr" } }}>
          <Skeleton variant="rounded" sx={{ height: 144, borderRadius: "16px" }} />
          <Skeleton variant="rounded" sx={{ height: 144, borderRadius: "16px" }} />
          <Skeleton variant="rounded" sx={{ height: 144, borderRadius: "16px" }} />
        </Box>

        {/* Per-product comparison */}
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { md: "repeat(3, 1fr)" } }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="rounded" sx={{ height: 176, borderRadius: "14px" }} />
          ))}
        </Box>

        {/* Priority breakdown */}
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 1.75 }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" sx={{ height: 192, borderRadius: "16px" }} />
          ))}
        </Box>

        {/* Priority × SLA-state matrix + trend chart */}
        <Box sx={{ display: "grid", gap: "18px", gridTemplateColumns: { lg: ".92fr 1.08fr" } }}>
          <Skeleton variant="rounded" sx={{ height: 300, borderRadius: "16px" }} />
          <Skeleton variant="rounded" sx={{ height: 300, borderRadius: "16px" }} />
        </Box>

        {/* New-issue volume */}
        <Skeleton variant="rounded" sx={{ height: 340, borderRadius: "16px" }} />

        {/* Attention set */}
        <Skeleton variant="rounded" sx={{ height: 420, borderRadius: "16px" }} />
      </Box>
    );
  }

  const tiers = overview.options.priorities;
  const colorOf = makeTierColorOf(tiers);
  const allClear = CLOCKS.every((c) => overview.hero.violated[c].n + overview.hero.atRisk[c].n === 0);
  const worst = overview.byProduct.find((p) => p.worst);
  const volMax = Math.max(1, ...overview.volume.flatMap((v) => v.weeks.map((w) => w.total)));
  const hasUnprioritisedVolume = overview.volume.some((v) => v.weeks.some((w) => w.byPriority.some((b) => b.priority == null && b.n > 0)));
  const volumeLegend = [
    ...tiers.map((t) => ({ key: t.priority, label: t.priority, color: colorOf(t.priority) })),
    ...(hasUnprioritisedVolume ? [{ key: "none", label: NO_PRIORITY_LABEL, color: NEUTRAL_TIER_COLOR }] : []),
  ];
  // The tier cards: one per tier in the API's tier list (as in the matrix and
  // the volume legend), with that tier's counts when the API returned a row.
  const tierCards = tiers.map((tier) => ({ tier, row: overview.byPriority.find((r) => r.priority === tier.priority) }));

  return (
    <Box aria-busy={isPlaceholderData}>
      {isError && overview && (
        <StaleDataAlert key={errorUpdatedAt} message={errorMessage(error, "Failed to refresh the dashboard")} />
      )}

      {/* All-clear banner */}
      {allClear && (
        <Box sx={{ mb: "22px", display: "flex", alignItems: "center", gap: 1.5, borderRadius: "12px", border: "1px solid color-mix(in srgb, var(--sla-ok) 35%, transparent)", bgcolor: "var(--sla-ok-tint)", px: "18px", py: 1.75 }}>
          <Box component="span" sx={{ display: "flex", height: 26, width: 26, alignItems: "center", justifyContent: "center", borderRadius: "50%", bgcolor: "var(--sla-ok)", fontSize: 15, fontWeight: 700, color: "var(--sla-ok-contrast-text)" }}>✓</Box>
          <Box>
            <Box sx={{ fontSize: 14, fontWeight: 600, color: "var(--sla-ok)" }}>Violated and at risk are at zero.</Box>
            <Box sx={{ fontSize: 12.5, color: "var(--sla-ok)" }}>
              Product team is within SLA across every area — no violated or at-risk issues on either clock right now.
            </Box>
          </Box>
        </Box>
      )}

      {/* Hero attention bar */}
      <Box component="section" sx={{ mb: "26px", display: "grid", gap: 1.75, gridTemplateColumns: { lg: "1fr 1fr .5fr" } }}>
        {CLOCKS.map((c) => (
          <Box key={c} role="group" aria-label={`${SLA_CLOCK_LABEL[c]} SLA`}>
            <Box sx={{ ...sectionLabelSx, mb: 1 }}>{SLA_CLOCK_LABEL[c]} SLA</Box>
            <Box sx={heroGroupSx}>
              <HeroCard
                label="Violated"
                drillTitle={`View violated ${c} issues`}
                n={overview.hero.violated[c].n}
                delta={overview.hero.violated[c].delta}
                spark={overview.hero.violated[c].spark}
                accent="var(--sla-violated)"
                onClick={() => drill({ bucket: "violated", clock: c })}
              />
              <HeroCard
                label="At risk"
                drillTitle={`View at risk ${c} issues`}
                n={overview.hero.atRisk[c].n}
                delta={overview.hero.atRisk[c].delta}
                spark={overview.hero.atRisk[c].spark}
                accent="var(--sla-at-risk)"
                onClick={() => drill({ bucket: "atRisk", clock: c })}
              />
            </Box>
          </Box>
        ))}
        <Box>
          <Box sx={{ ...sectionLabelSx, mb: 1 }}>&nbsp;</Box>
          <HeroCard
            label="On product side"
            n={overview.hero.productSide.n}
            delta={overview.hero.productSide.delta}
            spark={overview.hero.productSide.spark}
            accent="var(--sla-primary)"
            neutralDelta
            onClick={() => drill({ bucket: "productSide" })}
          />
        </Box>
      </Box>

      {/* Per-product comparison */}
      <Box component="section" sx={{ mb: "30px" }}>
        <Box sx={{ mb: 1.5, display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <Box sx={sectionLabelSx}>SLA load by product</Box>
          {worst && (
            <Box component="span" sx={{ fontSize: 12.5, color: "var(--sla-fg3)" }}>
              Needs attention: <Box component="b" sx={{ color: "var(--sla-violated)" }}>{productLabel(worst)}</Box>
            </Box>
          )}
        </Box>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { md: "repeat(3, 1fr)" } }}>
          {overview.byProduct.map((p) => {
            const value = productFilterValue(p);
            return (
              <ProjectCard
                key={`${p.owner}/${p.repository}`}
                product={p}
                focused={product === value}
                dim={!!product && product !== value}
                onFocus={() => setFilter("products", product === value ? "" : value)}
                onDrill={(target) => drill({ product: value, ...target })}
              />
            );
          })}
        </Box>
      </Box>

      {/* Priority breakdown */}
      <Box component="section" sx={{ mb: "14px" }}>
        <Box sx={{ ...sectionLabelSx, mb: 1.25 }}>SLA load by priority</Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 1.75 }}>
          {tierCards.map(({ row, tier }) => (
            <PriorityTierCard
              key={tier.priority}
              tier={tier}
              row={row}
              color={colorOf(tier.priority)}
              focused={priority === tier.priority}
              dim={!!priority && priority !== tier.priority}
              onFocusToggle={() => setFilter("priorities", priority === tier.priority ? "" : tier.priority)}
              onDrill={(bucket: SlaBucket, c: SlaClock) => drill({ priority: tier.priority, bucket, clock: c })}
            />
          ))}
        </Box>
      </Box>

      {/* Clock switch, shared by the matrix and the trend chart */}
      <Box sx={{ mb: 1.25, display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box sx={sectionLabelSx}>SLA clock</Box>
        <Segmented
          ariaLabel="SLA clock"
          options={CLOCKS.map((c) => ({ value: c, label: SLA_CLOCK_LABEL[c] }))}
          value={clock}
          onChange={setClock}
        />
      </Box>

      {/* Matrix + trend */}
      <Box component="section" sx={{ mb: "22px", display: "grid", gap: "18px", gridTemplateColumns: { lg: ".92fr 1.08fr" } }}>
        <PriorityStateMatrix
          tiers={tiers}
          rows={overview.byPriority}
          clock={clock}
          colorOf={colorOf}
          onDrill={(bucket, pValue) => drill({ bucket, clock, priority: pValue })}
        />
        <TimeseriesChart
          products={toFilterList(product)}
          clock={clock}
          colorOf={colorOf}
          activePriority={priority}
          onPriorityFilter={(value) => setFilter("priorities", value)}
        />
      </Box>

      {/* New-issue volume */}
      {overview.volume.length > 0 && (
        <Box component="section" aria-label="New-issue volume" sx={{ ...acrylicSurfaceSx, mb: "22px", borderRadius: "16px", border: "1px solid var(--sla-border)", px: "22px", py: 2.5, boxShadow: "0 1px 2px rgba(17,24,39,.04)" }}>
          <Box component="h2" sx={{ m: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.2, letterSpacing: "-0.01em" }}>New-issue volume</Box>
          <Box sx={{ mb: "18px", mt: 0.25, fontSize: 12.5, color: "var(--sla-fg3)" }}>Issues created per week (last 12 weeks)</Box>
          <Box sx={{ display: "grid", gap: "18px", gridTemplateColumns: { md: "repeat(3, 1fr)" } }}>
            {overview.volume.map((v) => {
              const value = productFilterValue(v);
              return (
                <VolumePanel
                  key={`${v.owner}/${v.repository}`}
                  item={v}
                  tiers={tiers}
                  colorOf={colorOf}
                  maxWeek={volMax}
                  onFilter={() => setFilter("products", product === value ? "" : value)}
                />
              );
            })}
          </Box>
          <Box role="list" aria-label="Volume legend" sx={{ mt: 2, display: "flex", flexWrap: "wrap", gap: 2, borderTop: "1px solid var(--sla-border-soft)", pt: 1.75, fontSize: 12, color: "var(--sla-fg2)" }}>
            {volumeLegend.map((l) => (
              <Box key={l.key} role="listitem" component="span" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <Box component="span" sx={{ height: 10, width: 10, borderRadius: "2px", bgcolor: l.color }} />
                {l.label}
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {/* Attention set */}
      <AttentionSet products={toFilterList(product)} priorities={toFilterList(priority)} />

      {/* Footer */}
      <Box sx={{ mt: 3, textAlign: "center", fontSize: 11.5, color: "var(--sla-no-sla)" }}>
        Read-only monitoring surface · Closed issues excluded from all KPIs and graphs · Violated and at-risk are counted per SLA clock and may overlap
      </Box>
    </Box>
  );
}
