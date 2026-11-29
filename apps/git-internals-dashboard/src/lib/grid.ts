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

import type { RowLayout } from "@lib/layout";

// Shared grid templates so issue-list headers and rows stay aligned.
export type IssueRowVariant = "full" | "compact";

/** Space between the grid's columns. */
export const ROW_COLUMN_GAP = "12px";

// From md the Issue column keeps at least 240px and takes the spare width;
// Created/Updated/Age are 72px; Product and Status shrink before anything
// overlaps. Between md and lg the Updated column is left out.
// full    = Issue | Resolution | Priority | Product | Status | Created (| Updated from lg)  (/issues)
// compact = Issue | Resolution | Priority | Product | Status | Age                          (attention list)
export const gridTemplate = (variant: IssueRowVariant, layout: Exclude<RowLayout, "stacked">): string => {
  const wide = layout === "wide";
  const lead = wide ? "minmax(240px, 1fr) 210px 80px minmax(0, 150px)" : "minmax(240px, 1fr) 180px 64px minmax(0, 120px)";
  const status = wide ? "minmax(0, 170px)" : "minmax(0, 130px)";
  return `${lead} ${status} 72px${variant === "full" && wide ? " 72px" : ""}`;
};
