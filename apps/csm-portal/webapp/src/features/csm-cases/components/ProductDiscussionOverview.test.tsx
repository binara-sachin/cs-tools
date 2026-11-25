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

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import ProductDiscussionOverview from "@features/csm-cases/components/ProductDiscussionOverview";
import type { ProductDiscussionDetail } from "@features/csm-cases/types/productWorkItems";

const base: ProductDiscussionDetail = {
  id: "wi-1",
  number: "PD0000001",
  title: "Login fails",
  github: { owner: "wso2", repository: "product-is", issueNumber: 12, state: "OPEN" },
  linkState: "ACTIVE",
};

function renderOverview(item: ProductDiscussionDetail) {
  return render(
    <MemoryRouter>
      <ProductDiscussionOverview item={item} caseLinkState={null} />
    </MemoryRouter>,
  );
}

describe("ProductDiscussionOverview linked cases", () => {
  it("lists every linked case and marks the originating one", () => {
    renderOverview({
      ...base,
      linkedCases: [
        { id: "c1", number: "CS0000001", linkSource: "CREATION", originating: true },
        { id: "c2", number: "CS0000002", linkSource: "MANUAL", originating: false },
        { id: "c3", number: "CS0000003", linkSource: "MANUAL", originating: false },
      ],
    });
    expect(screen.getByText("Linked cases (3)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CS0000001" })).toHaveAttribute("href", "/cases/c1");
    expect(screen.getByRole("link", { name: "CS0000003" })).toHaveAttribute("href", "/cases/c3");
    expect(screen.getAllByRole("img", { name: "Created from this case" })).toHaveLength(1);
    const first = screen.getByRole("link", { name: "CS0000001" }).parentElement as HTMLElement;
    expect(within(first).getByRole("img", { name: "Created from this case" })).toBeInTheDocument();
    expect(screen.queryByText(/Raised from/)).not.toBeInTheDocument();
  });

  it("falls back to the single case on an older backend", () => {
    renderOverview({ ...base, case: { id: "c1", number: "CS0000001" }, linkSource: "CREATION" });
    expect(screen.getByText("Linked cases (1)")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Created from this case" })).toBeInTheDocument();
  });

  it("shows a dash when there are none", () => {
    renderOverview(base);
    expect(screen.getByText("Linked cases (0)")).toBeInTheDocument();
  });
});

describe("ProductDiscussionOverview git issue", () => {
  it("links to the issue's own page under the Git Issue label", () => {
    renderOverview({
      ...base,
      github: { ...base.github, owner: "owner", repository: "repo", issueNumber: 7, htmlUrl: "https://github.com/owner/repo/issues/7" },
    });
    expect(screen.getByText("Git Issue")).toBeInTheDocument();
    expect(screen.queryByText("Repo")).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Git issue owner/repo#7 on GitHub" });
    expect(link).toHaveTextContent("owner/repo#7");
    expect(link).toHaveAttribute("href", "https://github.com/owner/repo/issues/7");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("builds the github.com issue URL when htmlUrl is missing or not http(s)", () => {
    renderOverview({
      ...base,
      github: { ...base.github, owner: "o", repository: "r", issueNumber: 3, htmlUrl: "javascript:alert(1)" },
    });
    expect(screen.getByRole("link", { name: "Git issue o/r#3 on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/o/r/issues/3",
    );
  });
});

describe("ProductDiscussionOverview removed fields", () => {
  it("does not show ABT team, Category or Priority", () => {
    renderOverview({ ...base, priority: "P2", category: "Bug", abtTeam: "Team" });
    expect(screen.queryByText("ABT team")).not.toBeInTheDocument();
    expect(screen.queryByText("Category")).not.toBeInTheDocument();
    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
  });
});
