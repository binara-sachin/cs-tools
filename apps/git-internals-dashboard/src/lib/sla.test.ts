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

import { describe, expect, it } from "vitest";
import { bucketColor, bucketLabel, fmtBudget, prettifyStatus } from "./sla";

describe("sla formatting", () => {
  it("prettifies an open status string: title case, underscores to spaces", () => {
    expect(prettifyStatus("WAITING_ON_PRODUCT_TEAM")).toBe("Waiting On Product Team");
    expect(prettifyStatus("OPEN")).toBe("Open");
    expect(prettifyStatus("SOMETHING_NEW")).toBe("Something New");
  });

  it("names a finished clock by its kind", () => {
    expect(bucketLabel("finished", "acknowledgement")).toBe("Acknowledged");
    expect(bucketLabel("finished", "resolution")).toBe("Resolved");
    expect(bucketLabel("none", "resolution")).toBe("No SLA");
  });

  it.each([
    [3600, "1h"],
    [8 * 3600, "8h"],
    [24 * 3600, "24h"],
    [60 * 3600, "60h"],
    [30 * 60, "30m"],
  ])("formats a budget of %i seconds as %s", (seconds, text) => {
    expect(fmtBudget(seconds)).toBe(text);
  });

  it("formats a missing budget as a dash", () => {
    expect(fmtBudget(null)).toBe("—");
  });

  it("falls back to the none style and the raw value for a bucket it does not know", () => {
    expect(bucketLabel("somethingNew", "resolution")).toBe("somethingNew");
    expect(bucketColor("somethingNew")).toBe(bucketColor("none"));
    expect(bucketLabel("constructor", "resolution")).toBe("constructor");
    expect(bucketColor("constructor")).toBe(bucketColor("none"));
  });
});
