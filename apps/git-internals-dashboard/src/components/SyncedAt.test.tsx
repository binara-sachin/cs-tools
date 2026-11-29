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

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { declaredStyle } from "@/testing/declaredStyle";
import { SyncedAt } from "./SyncedAt";

// Far enough after this module loads that the shared "now" ticker resyncs to the fake clock on subscribe.
const NOW = Date.parse("2040-06-01T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("SyncedAt", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows nothing while the overview has not loaded, so 'Not synced yet' never flashes", () => {
    const { container } = render(<SyncedAt lastSyncedOn={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says 'Not synced yet' once loaded with no sync time", () => {
    render(<SyncedAt lastSyncedOn={null} />);
    expect(screen.getByText("Not synced yet")).toBeInTheDocument();
  });

  it("says 'Synced 5m ago' in the quiet colour and with no tooltip for fresh data", () => {
    render(<SyncedAt lastSyncedOn={ago(5 * MINUTE)} />);
    const text = screen.getByText(/^Synced/);
    expect(text).toHaveTextContent("Synced 5m ago");
    expect(text).not.toHaveAttribute("title");
    expect(declaredStyle(text)).toContain("var(--sla-fg3)");
  });

  it("stays quiet at exactly six hours", () => {
    render(<SyncedAt lastSyncedOn={ago(6 * HOUR)} />);
    expect(screen.getByText(/^Synced/)).not.toHaveAttribute("title");
  });

  it("warns in the at-risk colour, with 'Data may be stale', when older than 6 hours", () => {
    render(<SyncedAt lastSyncedOn={ago(7 * HOUR)} />);
    const text = screen.getByText(/^Synced/);
    expect(text).toHaveTextContent("Synced 7h ago");
    expect(text).toHaveAttribute("title", "Data may be stale");
    expect(declaredStyle(text)).toContain("var(--sla-at-risk)");
  });

  it("is violated-coloured and reads 'Last synced 1d ago' when older than 24 hours", () => {
    render(<SyncedAt lastSyncedOn={ago(25 * HOUR)} />);
    const text = screen.getByText(/^Last synced/);
    expect(text).toHaveTextContent("Last synced 1d ago");
    expect(text).toHaveAttribute("title", "Data may be stale");
    expect(declaredStyle(text)).toContain("var(--sla-violated)");
  });
});
