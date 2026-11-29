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
import { makeTierColorOf, TIER_PALETTE } from "@lib/palette";
import { declaredStyle } from "@/testing/declaredStyle";
import { FIVE_TIERS, makeOverview, tiersOf } from "@/testing/fixtures";
import { PriorityTierCard } from "./PriorityTierCard";

const overview = makeOverview(FIVE_TIERS);
const tiers = tiersOf(FIVE_TIERS);

function renderCard(index: number, overrides: Partial<Parameters<typeof PriorityTierCard>[0]> = {}) {
  const props = {
    tier: tiers[index],
    row: overview.byPriority[index],
    color: makeTierColorOf(tiers)(tiers[index].priority),
    focused: false,
    dim: false,
    onFocusToggle: vi.fn(),
    onDrill: vi.fn(),
    ...overrides,
  };
  render(<PriorityTierCard {...props} />);
  return props;
}

describe("PriorityTierCard", () => {
  it("labels the tier by its key and shows both budgets", () => {
    renderCard(1);
    expect(screen.getByText("P1")).toBeTruthy();
    // P1: acknowledgement 2h, resolution 2 * 24h = 48h
    expect(screen.getByText("Ack 2h · Res 48h")).toBeTruthy();
  });

  it("shows a line per clock with its counts", () => {
    renderCard(1);
    expect(screen.getByRole("button", { name: "P1 acknowledgement violated" }).textContent).toContain("2");
    expect(screen.getByRole("button", { name: "P1 resolution violated" }).textContent).toContain("21");
  });

  it("shows 'No resolution SLA' instead of zeros for a tier without a resolution clock", () => {
    renderCard(0);
    expect(screen.getByText("No resolution SLA")).toBeTruthy();
    expect(screen.queryByText("No acknowledgement SLA")).toBeNull();
    expect(screen.queryByRole("button", { name: "P0 resolution violated" })).toBeNull();
    expect(screen.getByRole("button", { name: "P0 acknowledgement violated" })).toBeTruthy();
  });

  it("shows 'No acknowledgement SLA' for a tier without an acknowledgement clock", () => {
    renderCard(1, { tier: { ...tiers[1], acknowledgement: null } });
    expect(screen.getByText("No acknowledgement SLA")).toBeTruthy();
  });

  it("drills with the clicked count's bucket and clock, without toggling focus", () => {
    const { onDrill, onFocusToggle } = renderCard(2);
    fireEvent.click(screen.getByRole("button", { name: "P2 resolution at risk" }));
    expect(onDrill).toHaveBeenCalledWith("atRisk", "resolution");
    expect(onFocusToggle).not.toHaveBeenCalled();
  });

  it("toggles focus from its header", () => {
    const { onFocusToggle } = renderCard(2);
    fireEvent.click(screen.getByRole("button", { name: "Toggle focus on P2" }));
    expect(onFocusToggle).toHaveBeenCalledTimes(1);
  });

  it("renders zeros when the API returned no counts for the tier", () => {
    renderCard(1, { row: undefined });
    expect(screen.getByRole("button", { name: "P1 resolution violated" }).textContent).toContain("0");
  });

  it("paints the badge with the colour the palette assigns the tier's position", () => {
    renderCard(2);
    const badge = screen.getByText("P2");
    expect(declaredStyle(badge)).toContain(`background-color:${TIER_PALETTE[2]}`);
  });
});
