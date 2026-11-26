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

/**
 * Whether the internal Git issue / product discussion feature is on for this
 * deployment.
 *
 * Read from the runtime `window.config.CSM_GIT_INTERNALS_ENABLED` key, which
 * must match the backend's `GIT_INTERNALS_ENABLED`. Off is the default: only
 * `true` (the boolean, or the string `"true"` for platforms that inject config
 * as strings) turns it on. Off hides the Product discussions dashboard page
 * and the "Product discussion" option of the cases list type filters.
 *
 * Read at call time (not module load) so a test can set `window.config` per
 * case; the value is fixed for a real page load anyway. Exposed to the rest of
 * the app through `featureFlags.ts`.
 */
export function isGitInternalsEnabled(): boolean {
  const raw = window.config?.CSM_GIT_INTERNALS_ENABLED;
  return raw === true || (typeof raw === "string" && raw.trim().toLowerCase() === "true");
}
