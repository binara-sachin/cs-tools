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

// SLA display formatting shared by SlaBadge, IssueTimelineRow, and every
// card that shows a bucket or a budget.
import type { SlaBucket, SlaClock } from "@api/types";

export const SLA_BUCKETS: SlaBucket[] = ["violated", "atRisk", "onTrack", "paused", "finished", "none"];

export const SLA_CLOCK_LABEL: Record<SlaClock, string> = {
  acknowledgement: "Acknowledgement",
  resolution: "Resolution",
};

const BUCKET_LABEL: Record<Exclude<SlaBucket, "finished">, string> = {
  violated: "Violated",
  atRisk: "At risk",
  onTrack: "On track",
  paused: "Paused",
  none: "No SLA",
};

/** Display name of a bucket; a finished clock reads "Acknowledged" or "Resolved" by its clock. An unknown bucket shows as its raw value. */
export function bucketLabel(bucket: string, clock: SlaClock): string {
  if (bucket === "finished") return clock === "acknowledgement" ? "Acknowledged" : "Resolved";
  return Object.hasOwn(BUCKET_LABEL, bucket) ? BUCKET_LABEL[bucket as keyof typeof BUCKET_LABEL] : bucket;
}

// CSS-variable color refs — usable in both SVG (Recharts) and sx/style props.
export const SLA_BUCKET_COLOR: Record<SlaBucket, string> = {
  violated: "var(--sla-violated)",
  atRisk: "var(--sla-at-risk)",
  onTrack: "var(--sla-ok)",
  paused: "var(--sla-no-sla)",
  finished: "var(--sla-terminal)",
  none: "var(--sla-no-sla)",
};

/** Colour of a bucket; an unknown bucket gets the `none` style. */
export function bucketColor(bucket: string): string {
  return Object.hasOwn(SLA_BUCKET_COLOR, bucket) ? SLA_BUCKET_COLOR[bucket as SlaBucket] : SLA_BUCKET_COLOR.none;
}

/** Tinted background for a badge or dot in `color`. */
export function tintOf(color: string): string {
  return `color-mix(in srgb, ${color} 14%, transparent)`;
}

/** sx-prop style bundle for a badge of the given bucket. */
export function badgeSx(bucket: string): { borderColor: string; backgroundColor: string; color: string } {
  const color = bucketColor(bucket);
  return {
    borderColor: `color-mix(in srgb, ${color} 30%, transparent)`,
    backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
    color,
  };
}

/** Title-cases an open status string, underscores to spaces ("WAITING_ON_CS" -> "Waiting On Cs"). */
export function prettifyStatus(status: string): string {
  return status
    .split("_")
    .filter((w) => w !== "")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

/** Budget seconds -> display in hours ("60h"), or minutes when under one hour ("30m"). */
export function fmtBudget(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round((seconds / 3600) * 10) / 10}h`;
}

/** Age from creation: < 48h shown in hours, otherwise whole days. */
export function fmtAge(iso: string | null | undefined): string {
  if (!iso) return "—";
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 48) return `${Math.max(0, Math.round(h))}h`;
  return `${Math.round(h / 24)}d`;
}
