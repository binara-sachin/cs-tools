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
import { CaseRouteOverrideProvider } from "@context/case-tabs/CaseRouteOverrideContext";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const getMock = vi.fn();
const postMock = vi.fn();
const metaMock = vi.fn();
const draftMock = vi.fn();

vi.mock("@context/current-user/usePortalAccess", () => ({
  usePortalAccess: () => ({ canWrite: true }),
}));
vi.mock("@api/backend/client", () => ({
  useBackendApi: () => ({ get: getMock, post: postMock }),
}));
vi.mock("@features/case-tabs/hooks/useReportCaseTabMeta", () => ({
  useReportCaseTabMeta: (...args: unknown[]) => metaMock(...args),
}));
vi.mock("@features/case-tabs/hooks/useReportCaseTabDraft", () => ({
  useReportCaseTabDraft: (...args: unknown[]) => draftMock(...args),
}));

import ProductIssueDetailPage from "@features/csm-cases/pages/ProductIssueDetailPage";

function detail(over: Record<string, unknown> = {}) {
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
    },
    boardStatus: "WAITING_ON_CS",
    linkState: "ACTIVE",
    conversation: [],
    statusHistory: [],
    commands: [],
    ...over,
  };
}

function BackTarget() {
  const location = useLocation();
  return (
    <div data-testid="back-target">
      {location.pathname}
      <span data-testid="back-state">{JSON.stringify(location.state)}</span>
    </div>
  );
}

function renderPage(state: unknown = { from: "/dashboard/product-issues" }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, ...render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[{ pathname: "/product-issues/wi-1", state }]}>
        <Routes>
          <Route path="/product-issues/:id" element={<ProductIssueDetailPage />} />
          <Route path="*" element={<BackTarget />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ) };
}

describe("ProductIssueDetailPage", () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
    metaMock.mockReset();
    draftMock.mockReset();
  });

  it("shows a loading skeleton first", () => {
    getMock.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.queryByText("Login fails")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("shows an error with Retry that refetches", async () => {
    getMock.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    renderPage();
    expect(await screen.findByText("Could not load this product issue.")).toBeInTheDocument();
    const calls = getMock.mock.calls.length;
    getMock.mockResolvedValue(detail());
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Login fails")).toBeInTheDocument();
    expect(getMock.mock.calls.length).toBeGreaterThan(calls);
  });

  it("shows a not-found state when the issue no longer exists", async () => {
    getMock.mockResolvedValue(null);
    renderPage();
    expect(await screen.findByText("This product issue was not found.")).toBeInTheDocument();
  });

  it("reports repo#number as the tab label, with the PI number and title", async () => {
    getMock.mockResolvedValue(detail());
    renderPage();
    await screen.findByText("Login fails");
    expect(metaMock).toHaveBeenLastCalledWith("wi-1", {
      label: "product-is#12",
      internalId: "PI0000001",
      subject: "Login fails",
    });
    expect(screen.getByText("PI0000001")).toBeInTheDocument();
  });

  it("renders comment bodies as literal text, never HTML or markdown", async () => {
    getMock.mockResolvedValue(
      detail({
        conversation: [
          {
            id: "c1",
            author: "alice",
            body: "<b>x</b> **bold**\nline two",
            createdOn: "2026-01-01T00:00:00Z",
            origin: "GITHUB",
          },
        ],
      }),
    );
    renderPage();
    const body = await screen.findByText(/line two/);
    expect(body.textContent).toBe("<b>x</b> **bold**\nline two");
    expect(body.querySelector("b")).toBeNull();
    expect(body.querySelector("strong")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
  });

  it("links to GitHub safely", async () => {
    getMock.mockResolvedValue(detail());
    renderPage();
    const link = await screen.findByRole("link", { name: "PI0000001 on GitHub" });
    expect(link).toHaveAttribute("href", "https://github.com/wso2/product-is/issues/12");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows the SLA standing and the status history", async () => {
    getMock.mockResolvedValue(
      detail({
        sla: {
          state: "BREACHED",
          budgetSeconds: 86400,
          consumedSeconds: 90000,
          remainingSeconds: 0,
          percentage: 104,
          running: true,
        },
        statusHistory: [
          { id: "s1", fromStatus: "OPEN", toStatus: "IN_PROGRESS", occurredOn: "2026-01-02T00:00:00Z", source: "WEBHOOK" },
        ],
      }),
    );
    renderPage();
    expect(await screen.findByText("Breached")).toBeInTheDocument();
    expect(screen.getByText(/Open → In progress/)).toBeInTheDocument();
  });

  it("shows the SLA consumption text and the non-standard column hint", async () => {
    getMock.mockResolvedValue(
      detail({
        boardStatus: "OTHER",
        boardStatusRaw: "Needs triage",
        nonStandardColumn: true,
        sla: {
          state: "BREACHED",
          budgetSeconds: 86400,
          consumedSeconds: 90000,
          remainingSeconds: 0,
          percentage: 104,
          running: true,
        },
      }),
    );
    renderPage();
    expect(await screen.findByText("Breached")).toBeInTheDocument();
    expect(screen.getByText("25h of 24h")).toBeInTheDocument();
    expect(screen.getByText("Non-standard board column: Needs triage")).toBeInTheDocument();
  });

  it("reports an unsent comment draft to the tab", async () => {
    getMock.mockResolvedValue(detail());
    renderPage();
    const box = await screen.findByLabelText("Comment");
    expect(draftMock).toHaveBeenLastCalledWith("wi-1", false);
    fireEvent.change(box, { target: { value: "hello" } });
    expect(draftMock).toHaveBeenLastCalledWith("wi-1", true);
    fireEvent.change(box, { target: { value: "" } });
    expect(draftMock).toHaveBeenLastCalledWith("wi-1", false);
  });

  it("stops reporting a draft once the comment box is gone (link no longer active)", async () => {
    getMock.mockResolvedValue(detail());
    const { qc } = renderPage();
    fireEvent.change(await screen.findByLabelText("Comment"), { target: { value: "hello" } });
    expect(draftMock).toHaveBeenLastCalledWith("wi-1", true);
    getMock.mockResolvedValue(detail({ linkState: "INACCESSIBLE" }));
    await qc.invalidateQueries();
    await waitFor(() => expect(screen.queryByLabelText("Comment")).toBeNull());
    expect(draftMock).toHaveBeenLastCalledWith("wi-1", false);
  });

  it("Back goes to the page the user came from", async () => {
    getMock.mockResolvedValue(detail());
    renderPage();
    await screen.findByText("Login fails");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByTestId("back-target")).toHaveTextContent("/dashboard/product-issues");
  });

  it("inside a case tab: the id and Back target come from the override, Back uses the real router with parentState", async () => {
    getMock.mockResolvedValue(detail());
    const overrideNavigate = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/cases/case-9"]}>
          <Routes>
            <Route
              path="/cases/:caseId"
              element={
                <CaseRouteOverrideProvider
                  value={{
                    caseId: "wi-1",
                    kind: "product_issue",
                    pathname: "/product-issues/wi-1",
                    search: "",
                    hash: "",
                    state: { from: "/dashboard/product-issues", parentState: { from: "/customers/projects/p1" } },
                    navigate: overrideNavigate,
                  }}
                >
                  <ProductIssueDetailPage />
                </CaseRouteOverrideProvider>
              }
            />
            <Route path="*" element={<BackTarget />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText("Login fails");
    expect(getMock).toHaveBeenCalledWith("/product-work-items/wi-1");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByTestId("back-target")).toHaveTextContent("/dashboard/product-issues");
    expect(JSON.parse(screen.getByTestId("back-state").textContent ?? "")).toEqual({
      from: "/customers/projects/p1",
    });
    expect(overrideNavigate).not.toHaveBeenCalled();
  });

  it("Back falls back to /cases without a state", async () => {
    getMock.mockResolvedValue(detail());
    renderPage(null);
    await screen.findByText("Login fails");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByTestId("back-target")).toHaveTextContent("/cases");
  });
});
