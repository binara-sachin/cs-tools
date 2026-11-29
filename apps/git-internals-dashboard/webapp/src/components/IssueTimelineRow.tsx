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
import type { Item, SlaClock } from "@api/types";
import { RelativeTime } from "@components/RelativeTime";
import { productLabel } from "@lib/filters";
import { gridTemplate, type IssueRowVariant } from "@lib/grid";
import { tierLabel } from "@lib/palette";
import { bucketColor, bucketLabel, fmtAge, prettifyStatus, tintOf } from "@lib/sla";
import { safeHttpUrl } from "@lib/url";

const MONO = "var(--font-mono)";

interface IssueTimelineRowProps {
  item: Item;
  variant?: IssueRowVariant;
}

/** One clock's state badge with its elapsed percentage. */
function ClockCell({ item, clock }: { item: Item; clock: SlaClock }) {
  const { bucket, sla } = item[clock];
  const color = bucketColor(bucket);
  const hasClock = bucket !== "none";
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "10px", pr: 1.75 }} data-clock={clock}>
      <Box component="span" sx={{ borderRadius: "6px", px: 1.25, py: "3px", fontSize: 11.5, fontWeight: 600, bgcolor: tintOf(color), color, whiteSpace: "nowrap" }}>
        {bucketLabel(bucket, clock)}
      </Box>
      <Box component="span" sx={{ fontWeight: 600, lineHeight: 1, fontFamily: MONO, fontSize: 11.5, color: hasClock ? color : "var(--sla-fg3)" }}>
        {hasClock ? `${Math.round(sla.percentage)}%` : "—"}
      </Box>
    </Box>
  );
}

/** One work item's row in a list: both SLA clocks side by side. */
export function IssueTimelineRow({ item, variant = "compact" }: IssueTimelineRowProps) {
  const cols = gridTemplate(variant);
  const href = safeHttpUrl(item.htmlUrl);
  const linked = href !== "#";

  return (
    <Box sx={{ borderBottom: "1px solid var(--sla-border-soft)", "&:last-of-type": { borderBottom: "none" } }}>
      <Box sx={{ display: "grid", alignItems: "center", px: "22px", py: 1.5, gridTemplateColumns: cols }}>
        {/* Issue */}
        <Box
          component={linked ? "a" : "span"}
          {...(linked ? { href, target: "_blank", rel: "noopener noreferrer", title: "Open issue on GitHub" } : {})}
          sx={{ display: "flex", minWidth: 0, alignItems: "center", gap: "10px", pr: 1.75, color: "inherit", textDecoration: "none", ...(linked && { "&:hover": { color: "var(--sla-primary)" } }) }}
        >
          <Box component="span" sx={{ flexShrink: 0, fontWeight: 600, lineHeight: 1, color: "var(--sla-primary)", fontFamily: MONO, fontSize: 12.5 }}>
            #{item.issueNumber}
          </Box>
          <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 }}>
            {item.title}
          </Box>
        </Box>

        {/* Product */}
        <Box component="span" sx={{ fontSize: 12.5, color: "var(--sla-fg2)" }}>{productLabel(item)}</Box>

        {/* Pri */}
        <Box component="span" sx={{ fontSize: 11, fontWeight: 600, color: "var(--sla-fg2)", fontFamily: MONO }}>
          {item.priority == null ? "—" : tierLabel(item.priority)}
        </Box>

        {/* Status */}
        <span>
          <Box component="span" sx={{ borderRadius: "6px", px: 1.25, py: "3px", fontSize: 11.5, fontWeight: 500, bgcolor: "var(--sla-surface-track)", color: "var(--sla-fg2)" }}>
            {prettifyStatus(item.status)}
          </Box>
        </span>

        <ClockCell item={item} clock="acknowledgement" />
        <ClockCell item={item} clock="resolution" />

        {/* Age (compact) / Created + Updated (full) */}
        {variant === "full" ? (
          <>
            <Box component="span" sx={{ textAlign: "right", fontSize: 12, color: "var(--sla-fg3)", fontFamily: MONO }}>
              <RelativeTime iso={item.openedOn} />
            </Box>
            <Box component="span" sx={{ textAlign: "right", fontSize: 12, color: "var(--sla-fg3)", fontFamily: MONO }}>
              <RelativeTime iso={item.updatedOn} />
            </Box>
          </>
        ) : (
          <Box component="span" sx={{ textAlign: "right", fontSize: 12, color: "var(--sla-fg3)", fontFamily: MONO }}>
            {fmtAge(item.openedOn)}
          </Box>
        )}
      </Box>
    </Box>
  );
}
