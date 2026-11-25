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

/** A product label from the issue body, split into product and version. */
export interface ProductAndVersion {
  product: string | null;
  version: string | null;
}

const PRODUCT_VERSION = /^(.+)-(\d[\w.]*)$/;

/**
 * Splits a combined label such as `wso2is-6.1.0` at its last hyphen followed by
 * a digit-led version. A label without such a suffix (e.g. `wso2is`) is all
 * product. Blank or absent input gives nulls.
 */
export function splitProductLabel(label: string | null | undefined): ProductAndVersion {
  const trimmed = label?.trim();
  if (!trimmed) return { product: null, version: null };
  const match = PRODUCT_VERSION.exec(trimmed);
  if (!match) return { product: trimmed, version: null };
  return { product: match[1], version: match[2] };
}

/** Palette role for a GitHub-board priority such as `P1`; neutral when unknown. */
export function productPriorityRole(
  priority: string | null | undefined,
): "error" | "warning" | "info" | "default" {
  switch (priority?.trim().toUpperCase()) {
    case "P0":
    case "P1":
      return "error";
    case "P2":
      return "warning";
    case "P3":
      return "info";
    default:
      return "default";
  }
}

/** Display label for a GitHub-board priority: P1 (Critical), P2 (High), P3 (Medium);
 * any other value as given (trimmed); null when blank or absent. */
export function productPriorityLabel(priority: string | null | undefined): string | null {
  const trimmed = priority?.trim();
  if (!trimmed) return null;
  switch (trimmed.toUpperCase()) {
    case "P1":
      return "P1 (Critical)";
    case "P2":
      return "P2 (High)";
    case "P3":
      return "P3 (Medium)";
    default:
      return trimmed;
  }
}

/** Who opened the issue: the opener's email when there is one, else the login
 * parsed from the issue body. Blank values fall through; null when neither. */
export function creatorOf(item: {
  openedByEmail?: string | null;
  issueInfo?: { openedBy: string | null } | null;
}): string | null {
  if (hasText(item.openedByEmail)) return item.openedByEmail;
  if (hasText(item.issueInfo?.openedBy)) return item.issueInfo.openedBy;
  return null;
}

/** True when `value` has visible text. */
export function hasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
