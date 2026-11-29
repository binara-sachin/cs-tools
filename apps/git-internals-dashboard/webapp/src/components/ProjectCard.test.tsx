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
import { FIVE_TIERS, makeOverview } from "@/testing/fixtures";
import { ProjectCard } from "./ProjectCard";

const [ALPHA, GAMMA] = makeOverview(FIVE_TIERS).byProduct;

function renderCard(product = ALPHA, overrides: Partial<Parameters<typeof ProjectCard>[0]> = {}) {
  const props = { product, focused: false, dim: false, onFocus: vi.fn(), onDrill: vi.fn(), ...overrides };
  render(<ProjectCard {...props} />);
  return props;
}

describe("ProjectCard", () => {
  it("shows one line per clock with violated, at risk and on track counts, and no CS count", () => {
    renderCard();
    expect(screen.getByText("Acknowledgement")).toBeTruthy();
    expect(screen.getByText("Resolution")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Acknowledgement violated for Alpha" }).textContent).toContain("3");
    expect(screen.getByRole("button", { name: "Resolution violated for Alpha" }).textContent).toContain("6");
    expect(screen.getByRole("button", { name: "Resolution on track for Alpha" }).textContent).toContain("4");
    expect(screen.queryByText(/CS/)).toBeNull();
  });

  it("highlights the worst product", () => {
    renderCard();
    expect(screen.getByText("Worst")).toBeTruthy();
  });

  it("names an unmapped repository by owner/repository", () => {
    renderCard(GAMMA);
    expect(screen.getByRole("button", { name: "Focus product org/gamma" })).toBeTruthy();
    expect(screen.queryByText("Worst")).toBeNull();
  });

  it("drills with the clicked count's bucket and clock", () => {
    const { onDrill, onFocus } = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Resolution at risk for Alpha" }));
    expect(onDrill).toHaveBeenCalledWith({ bucket: "atRisk", clock: "resolution" });
    expect(onFocus).not.toHaveBeenCalled();
  });

  it("drills with no target from the Open count", () => {
    const { onDrill } = renderCard();
    fireEvent.click(screen.getByText("Open"));
    expect(onDrill).toHaveBeenCalledWith(undefined);
  });

  it("focuses the product from its header", () => {
    const { onFocus } = renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Focus product Alpha" }));
    expect(onFocus).toHaveBeenCalledTimes(1);
  });
});
