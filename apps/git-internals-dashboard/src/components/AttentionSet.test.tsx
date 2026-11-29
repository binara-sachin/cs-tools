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
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Item } from "@api/types";
import { AttentionSet } from "./AttentionSet";

const standing = (bucket: "violated" | "atRisk" | "onTrack") => ({ bucket, sla: {} });

/** Builds a minimal item whose two clocks are in the given buckets. */
const item = (n: number, acknowledgement: "violated" | "atRisk" | "onTrack", resolution: "violated" | "atRisk" | "onTrack") =>
  ({ id: String(n), issueNumber: n, acknowledgement: standing(acknowledgement), resolution: standing(resolution) }) as unknown as Item;

const items = [
  ...Array.from({ length: 12 }, (_, i) => item(i + 1, "violated", "onTrack")),
  ...Array.from({ length: 12 }, (_, i) => item(i + 101, "onTrack", "atRisk")),
];

const useItems = vi.fn<(filters: unknown) => { data: { items: Item[]; total: number } }>(() => ({ data: { items, total: items.length } }));
vi.mock("@api/hooks", () => ({ useItems: (filters: unknown) => useItems(filters) }));
vi.mock("@components/IssueTimelineRow", () => ({
  IssueTimelineRow: ({ item }: { item: { issueNumber: number } }) => <div data-testid="row">#{item.issueNumber}</div>,
}));

const renderSet = (ui: ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("AttentionSet", () => {
  it("requests the attention bucket sorted by slaPercentage, scoped to the filters", () => {
    renderSet(<AttentionSet products={["Alpha"]} priorities={["P1"]} />);
    expect(useItems).toHaveBeenCalledWith({
      bucket: "attention",
      sort: "slaPercentage",
      limit: 100,
      products: ["Alpha"],
      priorities: ["P1"],
    });
  });

  it("shows at most 10 rows even when more items qualify", () => {
    renderSet(<AttentionSet />);
    expect(screen.getAllByTestId("row")).toHaveLength(10);
  });

  it("offers only the Violated and At risk chips", () => {
    renderSet(<AttentionSet />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Violated", "At risk"]);
    expect(screen.queryByText(/CS/)).toBeNull();
  });

  it("still fills up to 10 rows after the Violated chip is toggled off, keeping items at risk on either clock", () => {
    renderSet(<AttentionSet />);
    fireEvent.click(screen.getByRole("button", { name: /Violated/ }));
    const rows = screen.getAllByTestId("row");
    expect(rows).toHaveLength(10);
    expect(rows[0]).toHaveTextContent("#101");
  });

  it("shows the server total in the heading and a View all link carrying the filters", () => {
    renderSet(<AttentionSet products={["Alpha"]} priorities={["P1"]} />);
    expect(screen.getByText("· 24 issues")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View all" }).getAttribute("href")).toBe("/issues?bucket=attention&products=Alpha&priorities=P1");
  });

  it("says none are among the fetched top rows, rather than all clear, when chips hide everything but the total is larger", () => {
    useItems.mockReturnValueOnce({ data: { items: [item(1, "onTrack", "onTrack")], total: 250 } });
    renderSet(<AttentionSet />);
    expect(screen.getByText("None of the top 1 match these chips")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View all 250 on the issues page" })).toBeTruthy();
    expect(screen.queryByText("No issues in the attention set")).toBeNull();
  });

  it("claims all clear only when the fetched rows are the whole set", () => {
    useItems.mockReturnValueOnce({ data: { items: [], total: 0 } });
    renderSet(<AttentionSet />);
    expect(screen.getByText("No issues in the attention set")).toBeTruthy();
  });
});
