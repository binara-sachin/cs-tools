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

// Priority tiers are data: this renders the dashboard and the issues page from
// a fixture whose tiers are named T1 and T2, to prove nothing depends on tier
// names beginning with "P" (or on any particular name at all).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FetchProgressProvider } from "@components/FetchProgressBar";
import { NEUTRAL_TIER_COLOR, TIER_PALETTE } from "@lib/palette";
import { declaredStyle } from "@/testing/declaredStyle";
import { RENAMED_TIERS, fetchMockFor } from "@/testing/fixtures";
import DashboardPage from "./dashboard/DashboardPage";
import IssuesPage from "./issues/IssuesPage";

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/", element: <DashboardPage /> },
      { path: "/issues", element: <IssuesPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <FetchProgressProvider>
        <RouterProvider router={router} />
      </FetchProgressProvider>
    </QueryClientProvider>,
  );
}

describe("tiers named T1 and T2", () => {
  beforeEach(() => {
    // @ts-expect-error -- partial config is fine for this test
    window.config = { GID_BACKEND_BASE_URL: "https://backend.example.test" };
    vi.stubGlobal("fetch", fetchMockFor(RENAMED_TIERS));
    // jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one.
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

  it("renders the dashboard's priority cards, matrix rows, volume legend and trend series with the tiers' own names", async () => {
    renderAt("/");

    for (const tier of RENAMED_TIERS) {
      expect(await screen.findByRole("button", { name: `Toggle focus on ${tier}` })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: `${tier} violated` })).toBeInTheDocument();
      expect(await screen.findByRole("button", { name: `Trend series ${tier}` })).toBeInTheDocument();
    }
    const legend = screen.getByRole("list", { name: "Volume legend" });
    expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual([...RENAMED_TIERS, "No priority"]);
  });

  it("colours each tier from the palette by its position, and no priority neutrally", async () => {
    renderAt("/");

    const badge = (await screen.findByRole("button", { name: "Toggle focus on T2" })).querySelector("span") as HTMLElement;
    expect(badge.textContent).toBe("T2");
    expect(declaredStyle(badge)).toContain(`background-color:${TIER_PALETTE[1]}`);

    const legend = screen.getByRole("list", { name: "Volume legend" });
    const swatches = within(legend)
      .getAllByRole("listitem")
      .map((li) => declaredStyle(li.firstElementChild as HTMLElement));
    expect(swatches[0]).toContain(`background-color:${TIER_PALETTE[0]}`);
    expect(swatches[1]).toContain(`background-color:${TIER_PALETTE[1]}`);
    expect(swatches[2]).toContain(`background-color:${NEUTRAL_TIER_COLOR}`);
  });

  it("renders the issues page with the tiers as priority options and an item's tier label", async () => {
    renderAt("/issues");

    // The first item is at the last tier.
    expect(await screen.findByText("T2")).toBeInTheDocument();
  });

  it("renders a tier past the end of the palette neutrally, without error", async () => {
    const names = Array.from({ length: TIER_PALETTE.length + 2 }, (_, i) => `X${i}`);
    vi.stubGlobal("fetch", fetchMockFor(names));
    renderAt("/");

    const last = names[names.length - 1];
    const badge = (await screen.findByRole("button", { name: `Toggle focus on ${last}` })).querySelector("span") as HTMLElement;
    expect(declaredStyle(badge)).toContain(`background-color:${NEUTRAL_TIER_COLOR}`);
    const inPalette = (await screen.findByRole("button", { name: `Toggle focus on ${names[TIER_PALETTE.length - 1]}` })).querySelector("span") as HTMLElement;
    expect(declaredStyle(inPalette)).toContain(`background-color:${TIER_PALETTE[TIER_PALETTE.length - 1]}`);
  });
});
