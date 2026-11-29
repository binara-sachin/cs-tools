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

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIVE_TIERS, fetchMockFor } from "@/testing/fixtures";
import IssuesPage from "./IssuesPage";

/** Renders IssuesPage under a fresh QueryClient and a memory router at /issues. */
function renderIssuesPage(initialEntries: string[] = ["/issues"]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/issues", element: <IssuesPage /> }], { initialEntries });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** Lets the pending fetches and their React Query updates settle under fake timers. */
async function settle() {
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
}

/** The URLs the fetch mock was called with for a route. */
const callsTo = (route: string) =>
  vi
    .mocked(fetch)
    .mock.calls.map(([input]) => new URL(String(input)))
    .filter((u) => u.pathname.endsWith(route));

describe("IssuesPage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // @ts-expect-error -- partial config is fine for this test
    window.config = { GID_BACKEND_BASE_URL: "https://backend.example.test" };
    vi.stubGlobal("fetch", fetchMockFor(FIVE_TIERS));
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    // @ts-expect-error -- test-only cleanup of the global window.config
    delete window.config;
  });

  it.each([
    ["Created", "created"],
    ["Updated", "updated"],
    ["Acknowledgement", "acknowledgementPercentage"],
    ["Resolution", "resolutionPercentage"],
  ])("clicking the sortable %s column header sets sort=%s", async (label, field) => {
    const router = renderIssuesPage();
    await settle();

    act(() => {
      fireEvent.click(screen.getByText(label));
    });

    expect(router.state.location.search).toContain(`sort=${field}`);
  });

  it("sorts by slaPercentage descending by default, without sort or order in the URL", async () => {
    const router = renderIssuesPage();
    await settle();

    const items = callsTo("/items")[0];
    expect(items.searchParams.get("sort")).toBe("slaPercentage");
    expect(items.searchParams.get("order")).toBe("desc");
    expect(router.state.location.search).toBe("");
  });

  it("shows the column headers Issue, Product, Pri, Status, Acknowledgement, Resolution, Created, Updated and no Opened by", async () => {
    renderIssuesPage();
    await settle();

    // Product and Status are also filter labels, so a header is only known to be among the matches.
    for (const label of ["Issue", "Product", "Pri", "Status", "Acknowledgement", "Resolution", "Created", "Updated"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText("Opened by")).toBeNull();
  });

  it("renders each item's row: title, product, tier label, status, and both clocks", async () => {
    renderIssuesPage();
    await settle();

    expect(screen.getByText("Fix the widget")).toBeTruthy();
    expect(screen.getByText("Untitled thing")).toBeTruthy();
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("org/gamma")).toBeTruthy();
    // The first item is at the last tier.
    expect(screen.getByText("P4")).toBeTruthy();
    expect(screen.getByText("Waiting On Product Team")).toBeTruthy();
    expect(screen.getByText("130%")).toBeTruthy();
    expect(screen.getByText("80%")).toBeTruthy();
  });

  it("talks only to the overview and items routes", async () => {
    renderIssuesPage();
    await settle();

    const paths = new Set(vi.mocked(fetch).mock.calls.map(([input]) => new URL(String(input)).pathname));
    expect(paths).toEqual(new Set(["/product-dashboard/items", "/product-dashboard/overview"]));
  });

  it("renders exactly the five filter dropdowns, none of the app header's own selects", async () => {
    renderIssuesPage();
    await settle();

    // The table's rows-per-page select is a sixth combobox, but not a filter.
    const filters = screen.getAllByRole("combobox").filter((c) => c.id.startsWith("filter-"));
    expect(filters.map((c) => c.id)).toEqual([
      "filter-products",
      "filter-priorities",
      "filter-statuses",
      "filter-acknowledgementBuckets",
      "filter-resolutionBuckets",
    ]);
    for (const label of ["Product", "Priority", "Status", "Acknowledgement SLA", "Resolution SLA"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.queryByLabelText("ABT Team")).toBeNull();
  });

  it("lists every tier from the API's priority options, P4 included, plus No priority", async () => {
    renderIssuesPage();
    await settle();

    act(() => {
      fireEvent.mouseDown(screen.getByLabelText("Priority"));
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([...FIVE_TIERS, "No priority"]);
  });

  it("lists the products from the API's options, and filters an unmapped one as Unmapped:<owner>/<repository>", async () => {
    const router = renderIssuesPage();
    await settle();

    act(() => {
      fireEvent.mouseDown(screen.getByLabelText("Product"));
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Alpha", "org/gamma"]);
    act(() => {
      fireEvent.click(screen.getByRole("option", { name: "org/gamma" }));
    });
    expect(new URLSearchParams(router.state.location.search).getAll("products")).toEqual(["Unmapped:org/gamma"]);
  });

  it("ticking two Status options sets repeated statuses= URL params, from the API's statuses prettified", async () => {
    const router = renderIssuesPage();
    await settle();

    act(() => {
      fireEvent.mouseDown(screen.getByLabelText("Status"));
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Open", "Waiting On Cs", "Waiting On Product Team"]);
    act(() => {
      fireEvent.click(screen.getByRole("option", { name: "Open" }));
    });
    act(() => {
      fireEvent.click(screen.getByRole("option", { name: "Waiting On Cs" }));
    });

    expect(new URLSearchParams(router.state.location.search).getAll("statuses")).toEqual(["OPEN", "WAITING_ON_CS"]);
  });

  it("offers each clock's buckets, naming a finished clock Acknowledged or Resolved", async () => {
    renderIssuesPage();
    await settle();

    act(() => {
      fireEvent.mouseDown(screen.getByLabelText("Acknowledgement SLA"));
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Violated",
      "At risk",
      "On track",
      "Paused",
      "Acknowledged",
      "No SLA",
    ]);
  });

  it("sends the two SLA filters as acknowledgementBuckets and resolutionBuckets", async () => {
    const router = renderIssuesPage(["/issues?acknowledgementBuckets=violated&acknowledgementBuckets=atRisk&resolutionBuckets=paused"]);
    await settle();

    const items = callsTo("/items").at(-1)!;
    expect(items.searchParams.getAll("acknowledgementBuckets")).toEqual(["violated", "atRisk"]);
    expect(items.searchParams.getAll("resolutionBuckets")).toEqual(["paused"]);
    // An SLA bucket has a dropdown, so it never shows a scope chip.
    expect(document.querySelector(".MuiChip-root")).toBeNull();
    expect(router.state.location.search).toContain("resolutionBuckets=paused");
  });

  it("sends products and priorities filters as repeated keys", async () => {
    renderIssuesPage(["/issues?products=Alpha&products=Unmapped%3Aorg%2Fgamma&priorities=P4&priorities=none"]);
    await settle();

    const items = callsTo("/items").at(-1)!;
    expect(items.searchParams.getAll("products")).toEqual(["Alpha", "Unmapped:org/gamma"]);
    expect(items.searchParams.getAll("priorities")).toEqual(["P4", "none"]);
  });

  it('shows "Clear filters (n)" once a filter is active, and clears the filter keys and bucket', async () => {
    const router = renderIssuesPage(["/issues?statuses=OPEN&bucket=attention"]);
    await settle();

    // 1 dropdown with a selection (statuses) + 1 for the bucket scope chip = 2.
    act(() => {
      fireEvent.click(screen.getByText("Clear filters (2)"));
    });

    const search = router.state.location.search;
    expect(search).not.toContain("statuses=");
    expect(search).not.toContain("bucket=");
  });

  it.each([
    ["productSide", "On product side"],
    ["attention", "Needs attention"],
    ["untracked", "No priority"],
  ])("renders a removable scope chip for the %s bucket, which has no dropdown equivalent", async (bucket, label) => {
    const router = renderIssuesPage([`/issues?bucket=${bucket}`]);
    await settle();

    expect(callsTo("/items").at(-1)!.searchParams.get("bucket")).toBe(bucket);
    const chip = screen.getByText(label).closest(".MuiChip-root")!;
    act(() => {
      fireEvent.click(chip.querySelector(".MuiChip-deleteIcon")!);
    });

    expect(router.state.location.search).not.toContain("bucket=");
  });

  it("does not send a bucket value that is not a scope bucket, such as the retired cs bucket", async () => {
    renderIssuesPage(["/issues?bucket=cs"]);
    await settle();

    expect(callsTo("/items").at(-1)!.searchParams.has("bucket")).toBe(false);
    expect(document.querySelector(".MuiChip-root")).toBeNull();
  });

  describe("paging from the URL", () => {
    it("falls back to the default page size for one that is not an option, so limit never exceeds 100", async () => {
      renderIssuesPage(["/issues?pageSize=500"]);
      await settle();
      expect(callsTo("/items").at(-1)!.searchParams.get("limit")).toBe("10");
    });

    it("keeps a page size that is an option", async () => {
      renderIssuesPage(["/issues?pageSize=50"]);
      await settle();
      expect(callsTo("/items").at(-1)!.searchParams.get("limit")).toBe("50");
    });

    it("treats a negative page as the first page", async () => {
      renderIssuesPage(["/issues?page=-3"]);
      await settle();
      expect(callsTo("/items").at(-1)!.searchParams.get("offset")).toBe("0");
    });

    it("moves to the last page when the total shrinks below the current page, instead of showing no matches", async () => {
      // The fixture's total is 2, so page 3 (offset 30) is past the end.
      const router = renderIssuesPage(["/issues?page=3"]);
      await settle();

      expect(router.state.location.search).not.toContain("page=");
      expect(screen.queryByText("No matching issues")).toBeNull();
      expect(screen.getByText("Fix the widget")).toBeTruthy();
    });
  });
});
