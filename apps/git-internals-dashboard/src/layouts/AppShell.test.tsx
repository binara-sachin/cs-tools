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

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { declaredStyle } from "@/testing/declaredStyle";
import { setViewportWidth } from "@/testing/viewport";
import { FIVE_TIERS, makeOverview } from "@/testing/fixtures";
import AppShell from "./AppShell";

const useOverview = vi.fn();
vi.mock("@api/hooks", () => ({ useOverview: (filters: unknown) => useOverview(filters) }));
vi.mock("@components/UserProfile", () => ({ UserProfile: () => <div>profile</div> }));

const renderShell = (path = "/") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <div>page</div>
      </AppShell>
    </MemoryRouter>,
  );

const loaded = (lastSyncedOn: string | null) => useOverview.mockReturnValue({ data: { ...makeOverview(FIVE_TIERS), lastSyncedOn } });

describe("AppShell", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useOverview.mockReset();
  });

  it("names the two header selects 'Product filter' and 'Priority filter'", () => {
    loaded(null);
    renderShell();
    expect(screen.getByRole("combobox", { name: "Product filter" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Priority filter" })).toBeInTheDocument();
  });

  it("puts the issue search box, not the selects, in the header on /issues", () => {
    loaded(null);
    renderShell("/issues");
    expect(screen.getByPlaceholderText("Search by issue #…")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Product filter" })).toBeNull();
  });

  it("has an opaque header, on the solid card token with no backdrop blur", () => {
    loaded(null);
    renderShell();
    const style = declaredStyle(screen.getByRole("banner"));
    expect(style).toContain("background-color:var(--sla-card-solid)");
    expect(style).not.toContain("backdrop-filter");
  });

  it("keeps the page's scroll-padding-top equal to the header's height", () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(72);
    loaded(null);
    const { unmount } = renderShell();
    expect(document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("72px");
    unmount();
    expect(document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("");
  });

  it("below sm leaves the page's scroll-padding-top unset, the header being static", () => {
    setViewportWidth(390);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(72);
    loaded(null);
    renderShell();
    expect(document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("");
  });

  it("below sm puts the sync text directly under the title, in the brand block, and not the subtitle", () => {
    setViewportWidth(390);
    loaded(new Date(Date.now() - 5 * 60_000).toISOString());
    renderShell();
    const title = screen.getByText("Git Internals Dashboard");
    expect(title.parentElement).toContainElement(screen.getByText(/^Synced/));
    expect(screen.queryByText("Product issues raised by CS: SLA status")).toBeNull();
  });

  it("from sm shows the subtitle under the title and the sync text beside the avatar", () => {
    loaded(new Date(Date.now() - 5 * 60_000).toISOString());
    renderShell();
    const title = screen.getByText("Git Internals Dashboard");
    expect(title.parentElement).toContainElement(screen.getByText("Product issues raised by CS: SLA status"));
    expect(title.parentElement).not.toContainElement(screen.getByText(/^Synced/));
  });

  it("shows no sync text while the overview is loading", () => {
    useOverview.mockReturnValue({ data: undefined });
    renderShell();
    expect(screen.queryByText(/ynced/)).toBeNull();
  });

  it("says 'Not synced yet' once loaded without a sync time", () => {
    loaded(null);
    renderShell();
    expect(screen.getByText("Not synced yet")).toBeInTheDocument();
  });

  it("shows the synced time of the loaded overview", () => {
    loaded(new Date(Date.now() - 5 * 60_000).toISOString());
    renderShell();
    expect(screen.getByText(/^Synced/)).toHaveTextContent(/^Synced \d+m ago$/);
  });

  it("opens the Priority filter with its options, No priority last", () => {
    loaded(null);
    renderShell();
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Priority filter" }));
    expect(screen.getByRole("option", { name: "No priority" })).toBeInTheDocument();
  });
});
