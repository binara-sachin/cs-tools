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

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SlaBadge } from "./SlaBadge";

describe("SlaBadge", () => {
  it("renders the human-readable label for a bucket", () => {
    render(<SlaBadge bucket="violated" clock="resolution" />);
    expect(screen.getByText("Violated")).toBeInTheDocument();
  });

  it("renders an em dash when bucket is null", () => {
    render(<SlaBadge bucket={null} clock="resolution" />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders an em dash when bucket is undefined", () => {
    render(<SlaBadge bucket={undefined} clock="acknowledgement" />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it.each([
    ["violated", "resolution", "Violated"],
    ["atRisk", "resolution", "At risk"],
    ["onTrack", "acknowledgement", "On track"],
    ["paused", "acknowledgement", "Paused"],
    ["finished", "acknowledgement", "Acknowledged"],
    ["finished", "resolution", "Resolved"],
    ["none", "resolution", "No SLA"],
  ] as const)("maps %s on the %s clock to label %s", (bucket, clock, label) => {
    render(<SlaBadge bucket={bucket} clock={clock} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
