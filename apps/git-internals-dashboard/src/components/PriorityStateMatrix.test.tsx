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
import { describe, expect, it, vi } from "vitest";
import type { ByPriorityRow } from "@api/types";
import { makeTierColorOf } from "@lib/palette";
import { declaredStyle } from "@/testing/declaredStyle";
import { FIVE_TIERS, RENAMED_TIERS, makeOverview, tiersOf } from "@/testing/fixtures";
import { PriorityStateMatrix } from "./PriorityStateMatrix";

const overview = makeOverview(FIVE_TIERS);
const tiers = tiersOf(FIVE_TIERS);

const STATE_LABELS = ["violated", "at risk", "on track", "paused", "resolved", "no sla"];

function renderMatrix(props: Partial<Parameters<typeof PriorityStateMatrix>[0]> = {}) {
  const onDrill = vi.fn();
  const onAckDrill = vi.fn();
  render(
    <PriorityStateMatrix tiers={tiers} rows={overview.byPriority} colorOf={makeTierColorOf(tiers)} onDrill={onDrill} onAckDrill={onAckDrill} {...props} />,
  );
  return { onDrill, onAckDrill };
}

/** The count shown in a named cell (a button, or plain text at zero). */
const cell = (name: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-cell="${name}"]`);
  if (!el) throw new Error(`no cell ${name}`);
  return el;
};
const count = (name: string) => Number(cell(name).textContent);

describe("PriorityStateMatrix", () => {
  it("always shows the resolution clock, with the columns Violated, At risk, On track, Paused, Resolved, No SLA and Total", () => {
    renderMatrix();
    for (const label of ["Violated", "At risk", "On track", "Paused", "Resolved", "No SLA", "Total"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText("Acknowledged")).toBeNull();
    expect(screen.queryByText("Clock running")).toBeNull();
    // P4: resolution violated = 20 + 4 (acknowledgement would be 5)
    expect(count("P4 violated")).toBe(24);
  });

  it("has one row per tier in the API's order, then No priority", () => {
    renderMatrix();
    const labels = [...FIVE_TIERS, "No priority"];
    const order = screen.getAllByTitle(/^(P\d|No priority)$/).map((el) => el.getAttribute("title"));
    expect(order).toEqual(labels);
  });

  it("shows each tier's resolution budget beside its label, and none for a tier without a resolution SLA or for no priority", () => {
    renderMatrix();
    // P1: 2 * 24h
    expect(document.querySelector('[data-row="P1"]')?.textContent).toContain("48h");
    expect(document.querySelector('[data-row="P4"]')?.textContent).toContain("120h");
    expect(document.querySelector('[data-row="P0"]')?.textContent).not.toMatch(/\d+h/);
    expect(document.querySelector('[data-row="none"]')?.textContent).not.toMatch(/\d+h/);
  });

  it.each([
    ["five tiers", FIVE_TIERS],
    ["renamed tiers", RENAMED_TIERS],
  ])("adds every row's state cells up to its Total (%s)", (_, names) => {
    const o = makeOverview(names);
    const t = tiersOf(names);
    renderMatrix({ tiers: t, rows: o.byPriority, colorOf: makeTierColorOf(t) });
    // The first tier has no resolution SLA and so no state cells; every other row, No priority included, has them.
    const labels = [...names.slice(1), "No priority"];
    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) {
      const sum = STATE_LABELS.reduce((total, state) => total + count(`${label} ${state}`), 0);
      expect(sum).toBe(count(`${label} open`));
    }
    // The All row adds up too: its Total is every row's open, its cells every row's counts.
    expect(STATE_LABELS.reduce((total, state) => total + count(`All ${state}`), 0)).toBe(count("All open"));
  });

  it("shows a tier with no resolution SLA as one 'No resolution SLA' cell, its Total, and ack buttons for its overdue and due-soon counts", () => {
    const { onAckDrill } = renderMatrix();
    const row = document.querySelector('[data-row="P0"]') as HTMLElement;
    expect(row.textContent).toContain("No resolution SLA");
    for (const state of STATE_LABELS) expect(document.querySelector(`[data-cell="P0 ${state}"]`)).toBeNull();
    expect(count("P0 open")).toBe(27);

    // P0's acknowledgement: violated 1, at risk 1.
    fireEvent.click(screen.getByRole("button", { name: "P0 ack overdue" }));
    expect(onAckDrill).toHaveBeenLastCalledWith("violated", "P0");
    fireEvent.click(screen.getByRole("button", { name: "P0 ack due soon" }));
    expect(onAckDrill).toHaveBeenLastCalledWith("atRisk", "P0");
    expect(screen.getByRole("button", { name: "P0 ack overdue" }).textContent).toBe("1 ack overdue");
  });

  it("shows no ack button for a tier with no resolution SLA whose acknowledgement counts are zero, and finds the tier by its null option, not its name", () => {
    const names = RENAMED_TIERS;
    const t = tiersOf(names);
    const rows = makeOverview(names).byPriority.map((r): ByPriorityRow =>
      r.priority === "T1" ? { ...r, sla: { ...r.sla, acknowledgement: { ...r.sla.acknowledgement, violated: 0, atRisk: 0 } } } : r,
    );
    renderMatrix({ tiers: t, rows, colorOf: makeTierColorOf(t) });
    const row = document.querySelector('[data-row="T1"]') as HTMLElement;
    expect(row.textContent).toContain("No resolution SLA");
    expect(row.querySelector("button")?.getAttribute("aria-label")).toBe("T1 open");
    // T2 has a resolution SLA.
    expect(document.querySelector('[data-row="T2"]')?.textContent).not.toContain("No resolution SLA");
  });

  it("clicking a tier's cell drills with the cell's bucket and the tier", () => {
    const { onDrill } = renderMatrix();
    fireEvent.click(screen.getByRole("button", { name: "P2 at risk" }));
    expect(onDrill).toHaveBeenCalledWith("atRisk", "P2");
  });

  it("clicking the No priority row drills with the none priority filter value", () => {
    const { onDrill } = renderMatrix();
    fireEvent.click(screen.getByRole("button", { name: "No priority open" }));
    expect(onDrill).toHaveBeenCalledWith(undefined, "none");
  });

  it("clicking the All row's cell, or All open, drills with no priority", () => {
    const { onDrill } = renderMatrix();
    fireEvent.click(screen.getByRole("button", { name: "All paused" }));
    expect(onDrill).toHaveBeenLastCalledWith("paused");
    fireEvent.click(screen.getByRole("button", { name: "All open" }));
    expect(onDrill).toHaveBeenLastCalledWith();
  });

  it("shows a zero as plain muted text, not a button, and drills nothing from it", () => {
    const { onDrill } = renderMatrix();
    // P4 has no resolved resolution items.
    const zero = cell("P4 resolved");
    expect(zero.textContent).toBe("0");
    expect(zero.tagName).toBe("SPAN");
    expect(screen.queryByRole("button", { name: "P4 resolved" })).toBeNull();
    fireEvent.click(zero);
    expect(onDrill).not.toHaveBeenCalled();
    expect(declaredStyle(zero)).toContain("color:var(--sla-fg3)");
    expect(declaredStyle(zero)).not.toContain("color-mix");
  });

  it("shows zeros for a tier the API returned no counts for", () => {
    renderMatrix({ rows: [] });
    expect(cell("P4 violated").textContent).toBe("0");
    expect(count("P4 open")).toBe(0);
  });

  it("fills the violated, at risk and on track cells with --sla-fg text, and leaves the paused, resolved and no SLA cells unfilled and muted", () => {
    renderMatrix();
    const violated = declaredStyle(screen.getByRole("button", { name: "P4 violated" }));
    expect(violated).toMatch(/background:color-mix\(in srgb,\s*var\(--sla-violated\)\s*\d+%,\s*transparent\)/);
    expect(violated).toMatch(/(^|;)color:var\(--sla-fg\)(;|$)/);
    for (const state of ["paused", "no sla"]) {
      const muted = declaredStyle(screen.getByRole("button", { name: `P4 ${state}` }));
      expect(muted).not.toContain("color-mix");
      expect(muted).toMatch(/(^|;)color:var\(--sla-fg2\)(;|$)/);
    }
  });

  it("emphasises the row of the header priority filter and dims the others, without changing any count", () => {
    renderMatrix({ activePriority: "P1" });
    expect(screen.getByTitle("P1").getAttribute("aria-current")).toBe("true");
    expect(screen.getByTitle("P2").getAttribute("aria-current")).toBeNull();
    expect(declaredStyle(document.querySelector('[data-row="P2"]')!)).toContain("opacity:0.45");
    expect(declaredStyle(document.querySelector('[data-row="P1"]')!)).toContain("opacity:1");
    expect(declaredStyle(document.querySelector('[data-row="none"]')!)).toContain("opacity:0.45");
    expect(count("P4 violated")).toBe(24);
    expect(count("All violated")).toBe(21 + 22 + 23 + 24);
  });

  it("emphasises the No priority row for the none filter value", () => {
    renderMatrix({ activePriority: "none" });
    expect(screen.getByTitle("No priority").getAttribute("aria-current")).toBe("true");
    expect(declaredStyle(document.querySelector('[data-row="P1"]')!)).toContain("opacity:0.45");
  });

  it("emphasises and dims nothing without a header priority filter", () => {
    renderMatrix();
    for (const el of document.querySelectorAll("[data-row]")) expect(declaredStyle(el)).toContain("opacity:1");
    expect(document.querySelector("[aria-current]")).toBeNull();
  });
});
