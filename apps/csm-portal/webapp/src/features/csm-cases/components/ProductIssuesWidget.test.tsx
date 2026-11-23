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

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import "@testing-library/jest-dom/vitest";

const getMock = vi.fn();

// The real client reads runtime config at module load (same approach as
// LinkedIncidentsListWidget.test.tsx).
vi.mock("@api/backend/client", () => ({
  useBackendApi: () => ({ get: getMock }),
}));

import { ProductIssuesWidget } from "@features/csm-cases/components/ProductIssuesWidget";

function IssuePage() {
  const location = useLocation();
  return (
    <div data-testid="issue-page">
      {location.pathname}|{(location.state as { from?: string } | null)?.from}
    </div>
  );
}

function renderWithProviders(ui: ReactElement, path = "/cases/case-1") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/cases/:id" element={ui} />
          <Route path="/product-issues/:id" element={<IssuePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function row(over: Record<string, unknown> = {}) {
  return {
    id: "wi-1",
    number: "PI0000001",
    title: "Login fails",
    github: {
      owner: "wso2",
      repository: "product-is",
      issueNumber: 12,
      htmlUrl: "https://github.com/wso2/product-is/issues/12",
      state: "OPEN",
      labels: [],
    },
    boardStatus: "WAITING_ON_PRODUCT_TEAM",
    boardStatusRaw: "Waiting on product team",
    lastActivityOn: "2026-01-01T00:00:00Z",
    linkState: "ACTIVE",
    ...over,
  };
}

describe("ProductIssuesWidget", () => {
  beforeEach(() => {
    getMock.mockReset();
  });

  it("renders nothing at all when the endpoint answers 404 (feature off)", async () => {
    getMock.mockResolvedValue(null);
    const { container } = renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
    await waitFor(() =>
      expect(getMock).toHaveBeenCalledWith("/cases/case-1/product-work-items"),
    );
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("renders nothing on a 403", async () => {
    getMock.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
    const { container } = renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("shows a loading state first", () => {
    getMock.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
    expect(screen.getByText("Product issues")).toBeInTheDocument();
    expect(screen.queryByText("No product issues linked to this case.")).not.toBeInTheDocument();
  });

  it("renders an empty state when nothing is linked", async () => {
    getMock.mockResolvedValue({ items: [] });
    renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
    expect(await screen.findByText("No product issues linked to this case.")).toBeInTheDocument();
  });

  it("shows an error state with retry for a server error", async () => {
    getMock.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
    expect(await screen.findByText("Could not load product issues.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("renders rows with status labels, GitHub links and link state", async () => {
    getMock.mockResolvedValue({
      items: [
        row(),
        row({
          id: "wi-2",
          number: "PI0000002",
          title: "Second",
          boardStatus: null,
          boardStatusRaw: null,
          github: { ...row().github, issueNumber: 13, htmlUrl: "https://github.com/wso2/product-is/issues/13", state: "CLOSED" },
          linkState: "INACCESSIBLE",
        }),
        row({ id: "wi-3", number: "PI0000003", title: "Third", boardStatus: "OTHER", boardStatusRaw: "Needs triage" }),
      ],
    });
    renderWithProviders(<ProductIssuesWidget caseId="case-1" />);

    expect(await screen.findByText("Product issues (3)")).toBeInTheDocument();
    expect(screen.getByText("Waiting on product team")).toBeInTheDocument();
    // no board status: falls back to the GitHub state
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("No longer accessible")).toBeInTheDocument();
    // OTHER shows the raw column name
    expect(screen.getByText("Needs triage")).toBeInTheDocument();
    expect(screen.queryByText("Other")).not.toBeInTheDocument();

    const link = screen.getByRole("link", { name: "PI0000001 on GitHub" });
    expect(link).toHaveAttribute("href", "https://github.com/wso2/product-is/issues/12");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("navigates to the product issue page, remembering this view, on a row click, Enter and Space", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    renderWithProviders(<ProductIssuesWidget caseId="case-1" />, "/cases/case-1?tab=x");

    const rowEl = await screen.findByLabelText("View product issue PI0000001");
    fireEvent.click(rowEl);
    expect(screen.getByTestId("issue-page")).toHaveTextContent("/product-issues/wi-1|/cases/case-1?tab=x");
  });

  it.each(["Enter", " "])("opens the issue with the %j key", async (key) => {
    getMock.mockResolvedValue({ items: [row()] });
    renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
    fireEvent.keyDown(await screen.findByLabelText("View product issue PI0000001"), { key });
    expect(screen.getByTestId("issue-page")).toHaveTextContent("/product-issues/wi-1");
  });

  describe("SLA standing", () => {
    const sla = (over: Record<string, unknown> = {}) => ({
      state: "OK",
      budgetSeconds: 86400,
      consumedSeconds: 36000,
      remainingSeconds: 50400,
      percentage: 41.67,
      running: true,
      pausedSince: null,
      priority: "P1",
      policyName: "Product Issue P1",
      schedule: "CS 24x7",
      ...over,
    });

    it.each([
      ["OK", "OK"],
      ["AT_RISK", "At risk"],
      ["PAUSED", "Paused (waiting on CS)"],
      ["MET", "Met"],
      ["BREACHED", "Breached"],
    ])("shows a %s chip", async (state, label) => {
      getMock.mockResolvedValue({ items: [row({ sla: sla({ state }) })] });
      renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
      expect(await screen.findByText(label)).toBeInTheDocument();
      expect(screen.getByText("10h of 24h")).toBeInTheDocument();
    });

    it("shows when a paused issue started waiting on CS", async () => {
      getMock.mockResolvedValue({
        items: [row({ sla: sla({ state: "PAUSED", running: false, pausedSince: "2026-11-18T08:00:00Z" }) })],
      });
      renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
      expect(await screen.findByText(/Waiting on CS since \S/)).toBeInTheDocument();
    });

    it("notes business hours for the 12x5 schedule", async () => {
      getMock.mockResolvedValue({ items: [row({ sla: sla({ schedule: "CS 12x5 IST" }) })] });
      renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
      expect(await screen.findByText("10h of 24h (business hours, IST)")).toBeInTheDocument();
    });

    it("shows no numbers for state NONE", async () => {
      getMock.mockResolvedValue({
        items: [
          row({
            sla: sla({
              state: "NONE",
              budgetSeconds: 0,
              consumedSeconds: 0,
              remainingSeconds: 0,
              percentage: 0,
              running: false,
              priority: null,
              policyName: null,
              schedule: null,
            }),
          }),
        ],
      });
      renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
      expect(await screen.findByText("No SLA")).toBeInTheDocument();
      expect(screen.queryByText(/ of /)).not.toBeInTheDocument();
      expect(screen.queryByText(/Waiting on CS since/)).not.toBeInTheDocument();
    });

    it("hints at a non-standard board column", async () => {
      getMock.mockResolvedValue({
        items: [row({ boardStatus: "OTHER", boardStatusRaw: "Needs triage", nonStandardColumn: true })],
      });
      renderWithProviders(<ProductIssuesWidget caseId="case-1" />);
      expect(await screen.findByText("Non-standard board column: Needs triage")).toBeInTheDocument();
    });
  });
});
