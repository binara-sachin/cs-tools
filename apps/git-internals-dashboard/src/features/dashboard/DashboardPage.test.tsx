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
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@api/types";
import { FetchProgressBar, FetchProgressProvider } from "@components/FetchProgressBar";
import { useFetchProgressActive } from "@lib/fetchProgress";
import { FIVE_TIERS, fetchMockFor, jsonResponse, makeOverview, makeTimeseries } from "@/testing/fixtures";
import DashboardPage from "./DashboardPage";

// Mirrors how AppShell wires the page-reported placeholder-data state into
// the progress bar it renders above its own header — DashboardPage itself no
// longer renders a progress bar in its own DOM.
function ProgressBarHost() {
  const active = useFetchProgressActive();
  return <FetchProgressBar active={active} />;
}

/** Renders DashboardPage under a fresh QueryClient and a memory router at /, with a stub /issues route so a drill navigation has somewhere to land. */
function renderDashboardPage(fetchMock: ReturnType<typeof vi.fn>, initialEntries: string[] = ["/"]) {
  vi.stubGlobal("fetch", fetchMock);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/", element: <DashboardPage /> },
      { path: "/issues", element: <div>Issues</div> },
    ],
    { initialEntries },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <FetchProgressProvider>
        <ProgressBarHost />
        <RouterProvider router={router} />
      </FetchProgressProvider>
    </QueryClientProvider>,
  );
  return router;
}

/** The URLs the fetch mock was called with for a route. */
const callsTo = (fetchMock: ReturnType<typeof vi.fn>, route: string) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input))).filter((u) => u.pathname.endsWith(route));

/** Waits for a drill to land on /issues and returns its query parameters. */
async function drilledSearch(router: ReturnType<typeof renderDashboardPage>) {
  await waitFor(() => expect(router.state.location.pathname).toBe("/issues"));
  return new URLSearchParams(router.state.location.search);
}

describe("DashboardPage", () => {
  beforeEach(() => {
    // @ts-expect-error -- partial config is fine for this test
    window.config = { GID_BACKEND_BASE_URL: "https://backend.example.test" };
    // jsdom has no ResizeObserver; recharts' ResponsiveContainer (used by TimeseriesChart) needs one.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    // @ts-expect-error -- test-only cleanup of the global window.config
    delete window.config;
  });

  it("shows the progress bar (not the full skeleton) while a filter change's fetch is in flight", async () => {
    let resolveFocusedOverview: ((r: Response) => void) | undefined;
    const base = fetchMockFor(FIVE_TIERS);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/overview") && url.searchParams.has("products")) {
        return new Promise<Response>((resolve) => {
          resolveFocusedOverview = resolve;
        });
      }
      return base(input);
    });

    renderDashboardPage(fetchMock);

    // Cold load settles: the product card renders, no progress bar yet.
    const focusButton = await screen.findByRole("button", { name: "Focus product Alpha" });
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    // Focus that product — this changes the `products` filter and the overview
    // query key, which the held promise above turns into a pending fetch.
    fireEvent.click(focusButton);

    await waitFor(() => expect(screen.getByRole("progressbar")).toBeInTheDocument());
    // The full-page skeleton must not reappear, and the previous data stays visible.
    expect(document.querySelectorAll(".MuiSkeleton-root")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Focus product Alpha" })).toBeInTheDocument();

    resolveFocusedOverview?.(jsonResponse(makeOverview(FIVE_TIERS)));

    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
  });

  describe("with five tiers, P0 to P4", () => {
    it("shows an Acknowledgement SLA and a Resolution SLA hero group, each with Violated and At risk, plus On product side", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));

      for (const clock of ["acknowledgement", "resolution"]) {
        const group = await screen.findByRole("group", { name: clock === "acknowledgement" ? "Acknowledgement SLA" : "Resolution SLA" });
        expect(within(group).getByTitle(`View violated ${clock} issues`)).toBeInTheDocument();
        expect(within(group).getByTitle(`View at risk ${clock} issues`)).toBeInTheDocument();
      }
      expect(screen.getByText("On product side")).toBeInTheDocument();
      expect(screen.queryByText(/CS/)).not.toBeInTheDocument();
    });

    it("renders a priority card for every tier, P4 included, and 'No resolution SLA' for the tier without that clock", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));

      for (const tier of FIVE_TIERS) {
        expect(await screen.findByRole("button", { name: `Toggle focus on ${tier}` })).toBeInTheDocument();
      }
      expect(screen.getAllByText("No resolution SLA")).toHaveLength(1);
      expect(screen.queryByText("No acknowledgement SLA")).not.toBeInTheDocument();
    });

    it("renders a matrix row for every tier, P4 included, plus No priority", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));

      await screen.findByRole("button", { name: "Toggle focus on P4" });
      for (const tier of FIVE_TIERS) {
        expect(screen.getByRole("button", { name: `${tier} violated` })).toBeInTheDocument();
      }
      expect(screen.getByRole("button", { name: "No priority violated" })).toBeInTheDocument();
    });

    it("lists every tier in the volume legend, P4 included, and No priority when some volume has none", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));

      const legend = await screen.findByRole("list", { name: "Volume legend" });
      expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual([...FIVE_TIERS, "No priority"]);
    });

    it("renders a trend series for every tier, P4 included", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));

      for (const tier of FIVE_TIERS) {
        expect(await screen.findByRole("button", { name: `Trend series ${tier}` })).toBeInTheDocument();
      }
    });

    it("switches the matrix and the trend chart between clocks, stored in the URL's clock parameter (default resolution)", async () => {
      const fetchMock = fetchMockFor(FIVE_TIERS);
      const router = renderDashboardPage(fetchMock);

      // Resolution by default: P4 violated = 24.
      expect((await screen.findByRole("button", { name: "P4 violated" })).textContent).toBe("24");
      await waitFor(() => expect(callsTo(fetchMock, "/timeseries").map((u) => u.searchParams.get("clock"))).toContain("resolution"));

      const clockSwitch = screen.getByRole("group", { name: "SLA clock" });
      fireEvent.click(within(clockSwitch).getByRole("button", { name: "Acknowledgement" }));

      expect(router.state.location.search).toContain("clock=acknowledgement");
      await waitFor(() => expect(screen.getByRole("button", { name: "P4 violated" }).textContent).toBe("5"));
      await waitFor(() => expect(callsTo(fetchMock, "/timeseries").map((u) => u.searchParams.get("clock"))).toContain("acknowledgement"));
    });

    it("reads the clock from the URL", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS), ["/?clock=acknowledgement"]);
      expect((await screen.findByRole("button", { name: "P4 violated" })).textContent).toBe("5");
    });

    it("requests the overview and timeseries scoped to the product filter in the URL", async () => {
      const fetchMock = fetchMockFor(FIVE_TIERS);
      renderDashboardPage(fetchMock, ["/?products=Alpha&priorities=P4"]);

      await screen.findByRole("button", { name: "Focus product Alpha" });
      const overview = callsTo(fetchMock, "/overview")[0];
      expect(overview.searchParams.getAll("products")).toEqual(["Alpha"]);
      expect(overview.searchParams.getAll("priorities")).toEqual(["P4"]);
      await waitFor(() => expect(callsTo(fetchMock, "/timeseries").length).toBeGreaterThan(0));
      expect(callsTo(fetchMock, "/timeseries")[0].searchParams.getAll("products")).toEqual(["Alpha"]);
    });

    it("lists the attention set's items with both clocks", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));
      expect(await screen.findByText("Fix the widget")).toBeInTheDocument();
    });
  });

  describe("drills", () => {
    it("drills a hero card to /issues through the clock's SLA bucket filter", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByTitle("View violated acknowledgement issues"));

      const search = await drilledSearch(router);
      expect(search.getAll("acknowledgementBuckets")).toEqual(["violated"]);
      expect(search.has("resolutionBuckets")).toBe(false);
    });

    it("drills the At risk resolution card to the resolution filter", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByTitle("View at risk resolution issues"));

      expect((await drilledSearch(router)).getAll("resolutionBuckets")).toEqual(["atRisk"]);
    });

    it("drills On product side to the productSide scope", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByTitle("View on product side issues"));

      expect((await drilledSearch(router)).get("bucket")).toBe("productSide");
    });

    it("carries the product filter through a drill link", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS), ["/?products=Alpha"]);
      fireEvent.click(await screen.findByTitle("View violated resolution issues"));

      const search = await drilledSearch(router);
      expect(search.getAll("products")).toEqual(["Alpha"]);
      expect(search.getAll("resolutionBuckets")).toEqual(["violated"]);
    });

    it("drills a product card's count with the product's filter value", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByRole("button", { name: "Resolution violated for Alpha" }));
      const alpha = await drilledSearch(router);
      expect(alpha.getAll("products")).toEqual(["Alpha"]);
      expect(alpha.getAll("resolutionBuckets")).toEqual(["violated"]);
    });

    it("drills an unmapped product card with Unmapped:<owner>/<repository>", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByRole("button", { name: "Acknowledgement on track for org/gamma" }));
      const search = await drilledSearch(router);
      expect(search.getAll("products")).toEqual(["Unmapped:org/gamma"]);
      expect(search.getAll("acknowledgementBuckets")).toEqual(["onTrack"]);
    });

    it("drills a priority card's count with the tier, bucket and clock", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByRole("button", { name: "P4 acknowledgement at risk" }));
      const search = await drilledSearch(router);
      expect(search.getAll("priorities")).toEqual(["P4"]);
      expect(search.getAll("acknowledgementBuckets")).toEqual(["atRisk"]);
    });

    it("drills a matrix cell with the selected clock, the bucket and the tier", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByRole("button", { name: "P4 paused" }));
      const search = await drilledSearch(router);
      expect(search.getAll("priorities")).toEqual(["P4"]);
      expect(search.getAll("resolutionBuckets")).toEqual(["paused"]);
    });

    it("drills the No priority matrix row with the none priority value", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS));
      fireEvent.click(await screen.findByRole("button", { name: "No priority violated" }));
      expect((await drilledSearch(router)).getAll("priorities")).toEqual(["none"]);
    });
  });

  describe("matrix drills with an active header filter", () => {
    it("inherits the header priority filter for the All row and the Total cell, so the list matches the cell", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS), ["/?priorities=P1"]);
      fireEvent.click(await screen.findByRole("button", { name: "All violated" }));
      const search = await drilledSearch(router);
      expect(search.getAll("priorities")).toEqual(["P1"]);
      expect(search.getAll("resolutionBuckets")).toEqual(["violated"]);
    });

    it("sends the row's own tier from a tier row even when the header filter differs", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS), ["/?priorities=P1"]);
      fireEvent.click(await screen.findByRole("button", { name: "P3 violated" }));
      expect((await drilledSearch(router)).getAll("priorities")).toEqual(["P3"]);
    });

    it("sends none only from the No priority row", async () => {
      const router = renderDashboardPage(fetchMockFor(FIVE_TIERS), ["/?priorities=P1"]);
      fireEvent.click(await screen.findByRole("button", { name: "No priority violated" }));
      expect((await drilledSearch(router)).getAll("priorities")).toEqual(["none"]);
    });
  });

  describe("tiers without counts", () => {
    it("still renders a priority card for a tier in the options that has no byPriority row", async () => {
      const base = fetchMockFor(FIVE_TIERS);
      const overview = makeOverview(FIVE_TIERS);
      overview.byPriority = overview.byPriority.filter((r) => r.priority !== "P3");
      const fetchMock = vi.fn((input: RequestInfo | URL) =>
        new URL(String(input)).pathname.endsWith("/overview") ? Promise.resolve(jsonResponse(overview)) : base(input),
      );
      renderDashboardPage(fetchMock);

      expect(await screen.findByRole("button", { name: "Toggle focus on P3" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "P3 resolution violated" }).textContent).toContain("0");
    });
  });

  describe("trend chart", () => {
    it("is dimmed and marked busy while a new clock's series is pending, instead of showing old lines as current", async () => {
      let resolveSeries: ((r: Response) => void) | undefined;
      const base = fetchMockFor(FIVE_TIERS);
      const fetchMock = vi.fn((input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/timeseries") && url.searchParams.get("clock") === "acknowledgement") {
          return new Promise<Response>((resolve) => {
            resolveSeries = resolve;
          });
        }
        return base(input);
      });
      renderDashboardPage(fetchMock);
      await screen.findByRole("button", { name: "Trend series P4" });
      expect(document.querySelector('[aria-busy="true"]')).toBeNull();

      fireEvent.click(within(screen.getByRole("group", { name: "SLA clock" })).getByRole("button", { name: "Acknowledgement" }));

      await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull());
      resolveSeries?.(jsonResponse(makeTimeseries(FIVE_TIERS)));
      await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull());
    });
  });

  describe("all clear", () => {
    const zeroed = (): Overview => {
      const overview = makeOverview(FIVE_TIERS);
      for (const clock of ["acknowledgement", "resolution"] as const) {
        overview.hero.violated[clock] = { n: 0, delta: 0, spark: [] };
        overview.hero.atRisk[clock] = { n: 0, delta: 0, spark: [] };
      }
      return overview;
    };

    it("shows the banner, mentioning violated and at risk only, when both are zero on both clocks", async () => {
      const base = fetchMockFor(FIVE_TIERS);
      const fetchMock = vi.fn((input: RequestInfo | URL) =>
        new URL(String(input)).pathname.endsWith("/overview") ? Promise.resolve(jsonResponse(zeroed())) : base(input),
      );
      renderDashboardPage(fetchMock);

      expect(await screen.findByText("Violated and at risk are at zero.")).toBeInTheDocument();
      expect(screen.queryByText(/CS/)).not.toBeInTheDocument();
    });

    it("hides the banner when either clock has a violated or at-risk item", async () => {
      renderDashboardPage(fetchMockFor(FIVE_TIERS));
      await screen.findByRole("button", { name: "Toggle focus on P4" });
      expect(screen.queryByText("Violated and at risk are at zero.")).not.toBeInTheDocument();
    });
  });
});
