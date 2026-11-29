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

import { cleanup, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Item } from "@api/types";
import type { IssueRowVariant } from "@lib/grid";
import { makeItems } from "@/testing/fixtures";
import { IssueTimelineRow } from "./IssueTimelineRow";

const [PRIORITISED, UNPRIORITISED, ACK_ONLY] = makeItems(["P0", "P1"]).items;

function renderRow(item: Item, variant?: IssueRowVariant, ackOnly?: boolean) {
  return render(<IssueTimelineRow item={item} variant={variant} ackOnly={ackOnly} />);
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
    expect(screen.getByText("Waiting on product team")).toBeTruthy();
  });

  it("shows an unmapped repository as owner/repository and no priority as a dash", () => {
    renderRow(UNPRIORITISED);
    expect(screen.getByText("org/gamma")).toBeTruthy();
    expect(screen.getAllByText("—")).toHaveLength(1);
  });

  it("lists the cells in the order Issue, Resolution, Priority, Product, Status, Age", () => {
    const { container } = renderRow(PRIORITISED);
    const cells = [...(container.querySelector("div > div > div") as HTMLElement).children].map((c) => c.textContent ?? "");
    expect(cells[0]).toContain("Fix the widget");
    expect(cells[1]).toContain("At risk");
    expect(cells[2]).toBe("P1");
    expect(cells[3]).toBe("Alpha");
    expect(cells[4]).toBe("Waiting on product team");
    expect(cells[5]).toMatch(/^\d+[hd]$/);
    expect(cells).toHaveLength(6);
  });

  it("shows the resolution clock as a state badge with time in SLA hours, never a percentage, and has no Acknowledgement cell", () => {
    const { container } = renderRow(PRIORITISED);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(res).getByText("At risk")).toBeTruthy();
    expect(within(res).getByText("5h left")).toBeTruthy();
    expect(container.textContent).not.toContain("%");
    expect(container.querySelector('[data-clock="acknowledgement"]')).toBeNull();
  });

  it("keeps the percentage and budget in the resolution cell's tooltip", () => {
    renderRow(PRIORITISED);
    expect(screen.getByTitle("80% of 24h budget · SLA hours on business")).toBeTruthy();
  });

  it("marks an overdue acknowledgement inline after the title", () => {
    renderRow(PRIORITISED);
    const marker = screen.getByText("Ack overdue by 3h");
    expect(marker.previousElementSibling?.textContent).toBe("Fix the widget");
  });

  it("marks an at-risk acknowledgement as due in, and an on-track one not at all", () => {
    renderRow(ACK_ONLY);
    expect(screen.getByText("Ack due in 6m")).toBeTruthy();
    cleanup();
    renderRow(UNPRIORITISED);
    expect(screen.queryByText(/^Ack /)).toBeNull();
  });

  it("shows a resolution bucket of none as 'No SLA' with no time text", () => {
    const { container } = renderRow(UNPRIORITISED);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(res).getByText("No SLA")).toBeTruthy();
    expect(res.textContent).toBe("No SLA");
  });

  it("for a tier with no resolution SLA shows 'Ack SLA only' and the acknowledgement state in the badge's place", () => {
    const { container } = renderRow(ACK_ONLY, "compact", true);
    const cell = container.querySelector('[data-clock="acknowledgement"]') as HTMLElement;
    expect(within(cell).getByText("At risk")).toBeTruthy();
    expect(within(cell).getByText("6m left")).toBeTruthy();
    expect(within(cell).getByText("Ack SLA only")).toBeTruthy();
    expect(container.querySelector('[data-clock="resolution"]')).toBeNull();
    expect(within(cell).queryByText("No SLA")).toBeNull();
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
