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
import { bucketLabel } from "@lib/sla";
import { makeItems } from "@/testing/fixtures";
import { setViewportWidth } from "@/testing/viewport";
import { IssueTimelineRow } from "./IssueTimelineRow";

const [PRIORITISED, UNPRIORITISED, ACK_ONLY] = makeItems(["P0", "P1"]).items;

function renderRow(item: Item, variant?: IssueRowVariant, ackOnly?: boolean) {
  return render(<IssueTimelineRow item={item} variant={variant} ackOnly={ackOnly} />);
}

const withAck = (item: Item, bucket: Item["acknowledgement"]["bucket"]): Item => ({ ...item, acknowledgement: { ...item.acknowledgement, bucket } });

describe("IssueTimelineRow", () => {
  it("renders the issue number, title and a link to the GitHub issue", () => {
    renderRow(PRIORITISED);
    expect(screen.getByText("Fix the widget")).toBeTruthy();
    expect(screen.getByText("#101")).toBeTruthy();
    expect(screen.getByTitle("Open issue on GitHub").getAttribute("href")).toBe("https://github.com/org/alpha/issues/101");
  });

  it("names the link by number and title, and opens GitHub in a new tab without leaking the opener", () => {
    renderRow(PRIORITISED);
    const link = screen.getByRole("link", { name: "#101 Fix the widget" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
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

  it("is a table row of cells in the order Issue, Resolution, Priority, Product, Status, Age", () => {
    renderRow(PRIORITISED);
    const cells = within(screen.getByRole("row")).getAllByRole("cell").map((c) => c.textContent ?? "");
    expect(cells[0]).toContain("Fix the widget");
    expect(cells[1]).toContain("At risk");
    expect(cells[2]).toBe("P1");
    expect(cells[3]).toBe("Alpha");
    expect(cells[4]).toBe("Waiting on product team");
    expect(cells[5]).toMatch(/ago$/);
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

  it("puts an overdue acknowledgement marker in the Resolution cell, under the badge, and not in the Issue cell", () => {
    const { container } = renderRow(PRIORITISED);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    const marker = within(res).getByText("Ack overdue by 3h");
    expect(marker.previousElementSibling?.textContent).toContain("At risk");
    expect(within(screen.getAllByRole("cell")[0]).queryByText(/^Ack( due| overdue|:)/)).toBeNull();
    expect(screen.getAllByText(/^Ack( due| overdue|:)/)).toHaveLength(1);
  });

  it("marks an at-risk acknowledgement as due in, and an on-track one not at all, for an issue with a resolution clock", () => {
    renderRow(withAck(PRIORITISED, "atRisk"));
    expect(screen.getByText(/^Ack due in /)).toBeTruthy();
    cleanup();
    renderRow(UNPRIORITISED);
    expect(screen.queryByText(/^Ack( due| overdue|:)/)).toBeNull();
  });

  it("shows a resolution bucket of none as 'No SLA' with no time text", () => {
    const { container } = renderRow(UNPRIORITISED);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(res).getByText("No SLA")).toBeTruthy();
    expect(res.textContent).toBe("No SLA");
  });

  it("for a tier with no resolution SLA shows muted 'No resolution SLA' with no badge, and the acknowledgement marker once", () => {
    const { container } = renderRow(ACK_ONLY, "compact", true);
    const cell = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    expect(within(cell).getByText("No resolution SLA")).toBeTruthy();
    expect(within(cell).queryByText("At risk")).toBeNull();
    expect(within(cell).queryByText("No SLA")).toBeNull();
    expect(within(cell).getByText("Ack due in 6m")).toBeTruthy();
    expect(screen.getAllByText(/^Ack( due| overdue|:)/)).toHaveLength(1);
    expect(screen.queryByText("Ack SLA only")).toBeNull();
  });

  it("shows an acknowledgement-only issue's marker when overdue, at risk and on track", () => {
    for (const [bucket, text] of [
      ["violated", /^Ack overdue by /],
      ["atRisk", /^Ack due in /],
      ["onTrack", /^Ack: .+ left$/],
    ] as const) {
      renderRow(withAck(ACK_ONLY, bucket), "compact", true);
      expect(screen.getAllByText(text)).toHaveLength(1);
      cleanup();
    }
    renderRow(withAck(ACK_ONLY, "finished"), "compact", true);
    expect(screen.queryByText(/^Ack( due| overdue|:)/)).toBeNull();
  });

  it('variant="full" shows Created and Updated as relative times, not the Age cell', () => {
    renderRow(PRIORITISED, "full");
    expect(screen.getAllByText(/ago$/).length).toBe(2);
  });

  it("full table row has Issue, Resolution, Acknowledgement, Priority, Product, Status, Created, Updated cells", () => {
    renderRow(PRIORITISED, "full");
    expect(screen.getAllByRole("cell")).toHaveLength(8);
  });

  it("full table row shows the acknowledgement badge in its own cell, and no acknowledgement marker in the resolution cell", () => {
    const { container } = renderRow(PRIORITISED, "full");
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    const ack = container.querySelector('[data-clock="acknowledgement"]') as HTMLElement;
    expect(res.nextElementSibling).toBe(ack);
    expect(within(ack).getByText(bucketLabel("violated", "acknowledgement"))).toBeTruthy();
    expect(within(res).getByText("At risk")).toBeTruthy();
    expect(within(res).queryByText(/^Ack( due| overdue|:)/)).toBeNull();
    expect(screen.queryByText(/^Ack( due| overdue|:)/)).toBeNull();
  });

  it("full table row for an acknowledgement-only item shows 'No resolution SLA' and the acknowledgement badge in its own cell", () => {
    const { container } = renderRow(ACK_ONLY, "full", true);
    const res = container.querySelector('[data-clock="resolution"]') as HTMLElement;
    const ack = container.querySelector('[data-clock="acknowledgement"]') as HTMLElement;
    expect(within(res).getByText("No resolution SLA")).toBeTruthy();
    expect(within(ack).getByText(bucketLabel("atRisk", "acknowledgement"))).toBeTruthy();
  });

  it("full is stacked between md and lg, with both clocks labelled, while compact is still a table row", () => {
    setViewportWidth(1000);
    renderRow(PRIORITISED, "full");
    const item = screen.getByRole("listitem");
    expect(screen.queryByRole("row")).toBeNull();
    expect(within(item).getByText("Resolution")).toBeTruthy();
    expect(within(item).getByText("Acknowledgement")).toBeTruthy();
    cleanup();
    renderRow(PRIORITISED, "compact");
    expect(screen.getByRole("row")).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it('variant="compact" (the default) shows the Age cell with the same relative-time text as the full variant\'s Created cell', () => {
    const { unmount } = renderRow(PRIORITISED);
    const age = screen.getByText(/ago$/).textContent;
    unmount();
    renderRow(PRIORITISED, "full");
    expect(screen.getAllByText(/ago$/)[0].textContent).toBe(age);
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

  describe("below md", () => {
    it("is a list item: line 1 the number and title link, line 2 the badge and time, the ack marker, the priority chip and the product", () => {
      setViewportWidth(390);
      renderRow(PRIORITISED, "compact");
      const item = screen.getByRole("listitem");
      expect(screen.queryByRole("row")).toBeNull();
      expect(screen.queryAllByRole("cell")).toHaveLength(0);
      expect(within(item).getByRole("link", { name: "#101 Fix the widget" })).toBeTruthy();
      for (const text of ["At risk", "5h left", "Ack overdue by 3h", "P1", "Alpha"]) expect(within(item).getByText(text)).toBeTruthy();
      expect(within(item).queryByText("Waiting on product team")).toBeNull();
      expect(within(item).queryByText(/ago$/)).toBeNull();
    });

    it("full variant shows labelled Resolution and Acknowledgement badges, the priority chip and the product", () => {
      setViewportWidth(390);
      renderRow(PRIORITISED, "full");
      const item = screen.getByRole("listitem");
      for (const text of ["Resolution", "Acknowledgement", "At risk", "5h left", bucketLabel("violated", "acknowledgement"), "P1", "Alpha"]) {
        expect(within(item).getByText(text)).toBeTruthy();
      }
      expect(within(item).queryByText(/^Ack( due| overdue|:)/)).toBeNull();
    });

    it("shows muted 'No resolution SLA' and the marker for an acknowledgement-only issue", () => {
      setViewportWidth(390);
      renderRow(ACK_ONLY, "compact", true);
      const item = screen.getByRole("listitem");
      expect(within(item).getByText("No resolution SLA")).toBeTruthy();
      expect(within(item).getAllByText(/^Ack( due| overdue|:)/)).toHaveLength(1);
    });
  });
});
