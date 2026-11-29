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

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Item } from "@api/types";
import type { IssueRowVariant } from "@lib/grid";
import { makeItems } from "@/testing/fixtures";
import { IssueTimelineRow } from "./IssueTimelineRow";

const [PRIORITISED, UNPRIORITISED] = makeItems(["P0", "P1"]).items;

function renderRow(item: Item, variant?: IssueRowVariant) {
  return render(<IssueTimelineRow item={item} variant={variant} />);
}

describe("IssueTimelineRow", () => {
  it("renders the issue number, title and a link to the GitHub issue", () => {
    renderRow(PRIORITISED);
    expect(screen.getByText("Fix the widget")).toBeTruthy();
    expect(screen.getByText("#101")).toBeTruthy();
    expect(screen.getByTitle("Open issue on GitHub").getAttribute("href")).toBe("https://github.com/org/alpha/issues/101");
  });

  it("shows the product name, the tier as its label, and the prettified status", () => {
    renderRow(PRIORITISED);
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("P1")).toBeTruthy();
    expect(screen.getByText("Waiting On Product Team")).toBeTruthy();
  });

  it("shows an unmapped repository as owner/repository and no priority as a dash", () => {
    renderRow(UNPRIORITISED);
    expect(screen.getByText("org/gamma")).toBeTruthy();
    // The priority cell, and the resolution clock's (no SLA) percentage.
    expect(screen.getAllByText("—")).toHaveLength(2);
  });

  it("shows both clocks, each with its state badge and elapsed percentage", () => {
    const { container } = renderRow(PRIORITISED);
    const ack = container.querySelector('[data-clock="acknowledgement"]') as HTMLElement;
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(ack).getByText("Violated")).toBeTruthy();
    expect(within(ack).getByText("130%")).toBeTruthy();
    expect(within(res).getByText("At risk")).toBeTruthy();
    expect(within(res).getByText("80%")).toBeTruthy();
  });

  it("shows a clock with no SLA as 'No SLA' with a dash instead of a percentage", () => {
    const { container } = renderRow(UNPRIORITISED);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(res).getByText("No SLA")).toBeTruthy();
    expect(within(res).getByText("—")).toBeTruthy();
  });

  it('variant="full" shows Created and Updated as relative times, not the Age cell', () => {
    renderRow(PRIORITISED, "full");
    expect(screen.getAllByText(/ago$/).length).toBe(2);
  });

  it('variant="compact" (the default) shows the Age cell via fmtAge, not a relative-time string', () => {
    renderRow(PRIORITISED);
    expect(screen.queryByText(/ago$/)).toBeNull();
    expect(screen.getByText(/^\d+[hd]$/)).toBeTruthy();
  });

  it("renders a row without a link or a new-tab target when the item has no htmlUrl", () => {
    const { container } = renderRow({ ...PRIORITISED, htmlUrl: null });
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("Fix the widget")).toBeTruthy();
  });

  it("renders a bucket it does not know with its raw value and the none style, without crashing", () => {
    const unknown = { ...PRIORITISED, resolution: { ...PRIORITISED.resolution, bucket: "somethingNew" as never } };
    const { container } = renderRow(unknown);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(res).getByText("somethingNew")).toBeTruthy();
  });
});
