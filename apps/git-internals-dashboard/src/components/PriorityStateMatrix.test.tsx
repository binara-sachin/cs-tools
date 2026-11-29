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

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeTierColorOf } from "@lib/palette";
import { FIVE_TIERS, makeOverview, tiersOf } from "@/testing/fixtures";
import { PriorityStateMatrix } from "./PriorityStateMatrix";

const overview = makeOverview(FIVE_TIERS);
const tiers = tiersOf(FIVE_TIERS);

function renderMatrix(clock: "acknowledgement" | "resolution", onDrill = vi.fn()) {
  render(<PriorityStateMatrix tiers={tiers} rows={overview.byPriority} clock={clock} colorOf={makeTierColorOf(tiers)} onDrill={onDrill} />);
  return onDrill;
}

describe("PriorityStateMatrix", () => {
  it("renders the running-clock group title and every column label", () => {
    renderMatrix("resolution");
    expect(screen.getByText("Clock running")).toBeTruthy();
    expect(screen.getByText("Violated")).toBeTruthy();
    expect(screen.getByText("At risk")).toBeTruthy();
    expect(screen.getByText("On track")).toBeTruthy();
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("Total")).toBeTruthy();
  });

  it("has one row per tier in the API's order, then No priority", () => {
    renderMatrix("resolution");
    const labels = [...FIVE_TIERS, "No priority"];
    for (const label of labels) expect(screen.getByTitle(label)).toBeTruthy();
    const order = screen.getAllByTitle(/^(P\d|No priority)$/).map((el) => el.getAttribute("title"));
    expect(order).toEqual(labels);
  });

  it("shows the acknowledgement clock's counts", () => {
    renderMatrix("acknowledgement");
    // P4 (position 4): acknowledgement violated = 1 + 4
    expect(screen.getByRole("button", { name: "P4 violated" }).textContent).toBe("5");
  });

  it("shows the resolution clock's counts", () => {
    renderMatrix("resolution");
    // P4: resolution violated = 20 + 4
    expect(screen.getByRole("button", { name: "P4 violated" }).textContent).toBe("24");
  });

  it("clicking a tier's cell drills with the cell's bucket and the tier", () => {
    const onDrill = renderMatrix("resolution");
    fireEvent.click(screen.getByRole("button", { name: "P2 at risk" }));
    expect(onDrill).toHaveBeenCalledWith("atRisk", "P2");
  });

  it("clicking the No priority row drills with the none priority filter value", () => {
    const onDrill = renderMatrix("resolution");
    fireEvent.click(screen.getByRole("button", { name: "No priority open" }));
    expect(onDrill).toHaveBeenCalledWith(undefined, "none");
  });

  it("clicking the All row's cell drills into the bucket with no priority", () => {
    const onDrill = renderMatrix("resolution");
    fireEvent.click(screen.getByRole("button", { name: "All paused" }));
    expect(onDrill).toHaveBeenCalledWith("paused");
  });

  it("shows zeros for a tier the API returned no counts for", () => {
    render(<PriorityStateMatrix tiers={tiers} rows={[]} clock="resolution" colorOf={makeTierColorOf(tiers)} onDrill={vi.fn()} />);
    expect(screen.getByRole("button", { name: "P4 violated" }).textContent).toBe("0");
  });
});
