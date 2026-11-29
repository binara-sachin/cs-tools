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

import type { IssueRowVariant, RowLayout } from "@lib/layout";

// Shared grid templates so issue-list headers and rows stay aligned.
export type { IssueRowVariant };

/** Space between the grid's columns. */
export const ROW_COLUMN_GAP = "12px";

// The Issue column keeps at least 240px and takes the spare width; Created/
// Updated/Age are 72px; Product and Status shrink before anything overlaps.
// full    = Issue | Resolution | Acknowledgement | Priority | Product | Status | Created | Updated
//           (/issues; eight columns, only laid out as a table from lg, so always "wide")
// compact = Issue | Resolution | Priority | Product | Status | Age
//           (attention list; "table" from md, "wide" from lg, with narrower columns in "table")
export const gridTemplate = (variant: IssueRowVariant, layout: Exclude<RowLayout, "stacked">): string => {
  if (variant === "full") {
    return "minmax(240px, 1fr) 190px 190px 80px minmax(0, 150px) minmax(0, 170px) 72px 72px";
  }
  const wide = layout === "wide";
  const lead = wide ? "minmax(240px, 1fr) 210px 80px minmax(0, 150px)" : "minmax(240px, 1fr) 180px 64px minmax(0, 120px)";
  const status = wide ? "minmax(0, 170px)" : "minmax(0, 130px)";
  return `${lead} ${status} 72px`;
};
