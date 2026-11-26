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
import { CaseRouteOverrideProvider } from "@context/case-tabs/CaseRouteOverrideContext";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import "@testing-library/jest-dom/vitest";

const getMock = vi.fn();
const postMock = vi.fn();
const deleteMock = vi.fn();

// The real client reads runtime config at module load (same approach as
// LinkedIncidentsListWidget.test.tsx).
vi.mock("@api/backend/client", () => ({
  useBackendApi: () => ({ get: getMock, post: postMock, delete: deleteMock }),
}));

import { ProductDiscussionsWidget } from "@features/csm-cases/components/ProductDiscussionsWidget";

function IssuePage() {
  const location = useLocation();
  return (
    <div data-testid="issue-page">
      {location.pathname}|{(location.state as { from?: string } | null)?.from}
      <span data-testid="issue-state">{JSON.stringify(location.state)}</span>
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
          <Route path="/somewhere-else" element={ui} />
          <Route path="/product-discussions/:id" element={<IssuePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function row(over: Record<string, unknown> = {}) {
  return {
    id: "wi-1",
    number: "PD0000001",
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

describe("ProductDiscussionsWidget", () => {
  beforeEach(() => {
    getMock.mockReset();
  });

  it("renders nothing at all when the endpoint answers 404 (feature off)", async () => {
    getMock.mockResolvedValue(null);
    const { container } = renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    await waitFor(() =>
      expect(getMock).toHaveBeenCalledWith("/cases/case-1/product-work-items"),
    );
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("renders nothing on a 403", async () => {
    getMock.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
    const { container } = renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("renders nothing while the query is pending", () => {
    getMock.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    expect(screen.queryByText("Product discussions")).not.toBeInTheDocument();
    expect(screen.queryByText("No product discussions linked to this case.")).not.toBeInTheDocument();
  });

  it("the hidden Actions header is 1px, not 100% of the card", async () => {
    getMock.mockResolvedValue({ items: [] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    const actions = await screen.findByText("Actions");
    expect(getComputedStyle(actions).width).toBe("1px");
    expect(getComputedStyle(actions.closest("th") as HTMLElement).width).toBe("1%");
  });

  it("renders an empty state when nothing is linked", async () => {
    getMock.mockResolvedValue({ items: [] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    expect(await screen.findByText("No product discussions linked to this case.")).toBeInTheDocument();
  });

  it("shows an error state with retry for a server error", async () => {
    getMock.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    expect(await screen.findByText("Could not load product discussions.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("renders the Issue, Status and Last activity columns and a hidden Actions column", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    await screen.findByText("product-is#12");
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Discussion", "Status", "Last activity", "Actions"]);
  });

  it("renders rows with status labels, repo#number, link state and no GitHub link", async () => {
    getMock.mockResolvedValue({
      items: [
        row(),
        row({
          id: "wi-2",
          number: "PD0000002",
          title: "Second",
          boardStatus: null,
          boardStatusRaw: null,
          github: { ...row().github, issueNumber: 13, htmlUrl: "https://github.com/wso2/product-is/issues/13", state: "CLOSED" },
          linkState: "INACCESSIBLE",
        }),
        row({ id: "wi-3", number: "PD0000003", title: "Third", boardStatus: "OTHER", boardStatusRaw: "Needs triage" }),
      ],
    });
    const { container } = renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);

    expect(await screen.findByText("Product discussions (3)")).toBeInTheDocument();
    expect(screen.getAllByText("product-is#12")).toHaveLength(2);
    expect(screen.getByText("product-is#13")).toBeInTheDocument();
    expect(screen.getByText("Waiting on product team")).toBeInTheDocument();
    // no board status: falls back to the GitHub state
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("No longer accessible")).toBeInTheDocument();
    // OTHER shows the raw column name
    expect(screen.getByText("Needs triage")).toBeInTheDocument();
    expect(screen.queryByText("Other")).not.toBeInTheDocument();
    // the title and PD number are only in the tooltip, not in the cells
    expect(screen.queryByText("Login fails")).not.toBeInTheDocument();
    expect(screen.queryByText("PD0000001")).not.toBeInTheDocument();
    // no link to GitHub anywhere in the card
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("a[href]")).toBeNull();
  });

  it("puts owner/repo#n, the PD number and the title in the Issue cell's tooltip", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    fireEvent.mouseOver(await screen.findByText("product-is#12"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "wso2/product-is#12 · PD0000001 · Login fails",
    );
  });

  it("navigates to the product discussion page, remembering this view, on a row click", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />, "/cases/case-1?tab=x");

    const rowEl = (await screen.findByText("product-is#12")).closest("tr") as HTMLElement;
    fireEvent.click(rowEl);
    expect(screen.getByTestId("issue-page")).toHaveTextContent("/product-discussions/wi-1|/cases/case-1?tab=x");
  });

  it("uses the real router, not the case tab's override navigate, and hands the tab's state on", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    const overrideNavigate = vi.fn();
    renderWithProviders(
      <CaseRouteOverrideProvider
        value={{
          caseId: "case-1",
          kind: "case",
          pathname: "/cases/case-1",
          search: "?tab=y",
          hash: "",
          state: { from: "/customers/projects/p1" },
          navigate: overrideNavigate,
        }}
      >
        <ProductDiscussionsWidget caseId="case-1" />
      </CaseRouteOverrideProvider>,
      "/somewhere-else",
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open product discussion product-is#12" }));
    expect(screen.getByTestId("issue-page")).toHaveTextContent("/product-discussions/wi-1");
    expect(JSON.parse(screen.getByTestId("issue-state").textContent ?? "")).toEqual({
      from: "/cases/case-1?tab=y",
      parentState: { from: "/customers/projects/p1" },
    });
    expect(overrideNavigate).not.toHaveBeenCalled();
  });

  it("offers a focusable native control that opens the issue; the row itself is not a button", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    const control = await screen.findByRole("button", { name: "Open product discussion product-is#12" });
    expect(control.tagName).toBe("BUTTON");
    expect(control).not.toHaveAttribute("tabindex", "-1");
    control.focus();
    expect(control).toHaveFocus();
    // A native button turns Enter / Space into a click.
    fireEvent.click(control);
    expect(screen.getByTestId("issue-page")).toHaveTextContent("/product-discussions/wi-1");
    const tr = control.closest("tr") as HTMLElement;
    expect(tr).not.toHaveAttribute("role");
    expect(tr).not.toHaveAttribute("tabindex");
  });

  describe("non-standard column hint", () => {
    it("hints at a non-standard board column", async () => {
      getMock.mockResolvedValue({
        items: [row({ boardStatus: "OTHER", boardStatusRaw: "Needs triage", nonStandardColumn: true })],
      });
      renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
      expect(await screen.findByText("Non-standard board column: Needs triage")).toBeInTheDocument();
    });
  });
});

describe("ProductDiscussionsWidget — linking and unlinking", () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
    deleteMock.mockReset();
  });

  const originating = {
    id: "case-1",
    number: "CS0000001",
    linkSource: "CREATION",
    originating: true,
  };
  const manual = { id: "case-1", number: "CS0000001", linkSource: "MANUAL", originating: false };

  it("shows the link button only with canWrite", async () => {
    getMock.mockResolvedValue({ items: [row()] });
    const { unmount } = renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    await screen.findByText("product-is#12");
    expect(screen.queryByRole("button", { name: "Link existing discussion" })).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" canWrite />);
    expect(await screen.findByRole("button", { name: "Link existing discussion" })).toBeInTheDocument();
  });

  it("offers a single link button in the empty state", async () => {
    getMock.mockResolvedValue({ items: [] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" canWrite />);
    await screen.findByText("No product discussions linked to this case.");
    expect(screen.getAllByRole("button", { name: "Link existing discussion" })).toHaveLength(1);
    expect(screen.getByText("No product discussions linked to this case.")).toBeInTheDocument();
  });

  it("marks the originating row with the 'Created from this case' icon and no unlink button, even without canWrite", async () => {
    getMock.mockResolvedValue({ items: [row({ linkedCases: [originating] })] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    expect(await screen.findByRole("img", { name: "Created from this case" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unlink from this case" })).not.toBeInTheDocument();
  });

  it("treats a CREATION link as originating on an older backend", async () => {
    getMock.mockResolvedValue({
      items: [row({ case: { id: "case-1", number: "CS0000001" }, linkSource: "CREATION" })],
    });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" canWrite />);
    expect(await screen.findByRole("img", { name: "Created from this case" })).toBeInTheDocument();
  });

  it("shows no unlink button without canWrite", async () => {
    getMock.mockResolvedValue({ items: [row({ linkedCases: [manual] })] });
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" />);
    await screen.findByText("product-is#12");
    expect(screen.queryByRole("button", { name: "Unlink from this case" })).not.toBeInTheDocument();
  });

  it("unlink does not open the row, and confirming sends DELETE", async () => {
    getMock.mockResolvedValue({ items: [row({ linkedCases: [manual] })] });
    deleteMock.mockResolvedValue(undefined);
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Unlink from this case" }));
    expect(screen.queryByTestId("issue-page")).not.toBeInTheDocument();
    expect(await screen.findByText("Unlink product discussion?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));
    await waitFor(() =>
      expect(deleteMock).toHaveBeenCalledWith("/cases/case-1/product-work-items/wi-1/link"),
    );
    expect(screen.queryByTestId("issue-page")).not.toBeInTheDocument();
  });

  it("shows the server message when the unlink fails", async () => {
    getMock.mockResolvedValue({ items: [row({ linkedCases: [manual] })] });
    deleteMock.mockRejectedValue(new Error("The originating case cannot be unlinked."));
    renderWithProviders(<ProductDiscussionsWidget caseId="case-1" canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Unlink from this case" }));
    fireEvent.click(await screen.findByRole("button", { name: "Unlink" }));
    expect(await screen.findByText("The originating case cannot be unlinked.")).toBeInTheDocument();
  });
});
