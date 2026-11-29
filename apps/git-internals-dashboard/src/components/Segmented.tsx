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

import { Box } from "@mui/material";

interface SegmentedProps<T extends string | number> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  /** Disables every option; `title` then says why. */
  disabled?: boolean;
  title?: string;
  /** "outline" is the lighter secondary style: an outlined, tinted active option instead of a solid fill. */
  variant?: "solid" | "outline";
}

/** A small pill-shaped single-select control (clock, metric and window pickers). */
export function Segmented<T extends string | number>({ options, value, onChange, ariaLabel, disabled = false, title, variant = "solid" }: SegmentedProps<T>) {
  return (
    <Box
      role="group"
      aria-label={ariaLabel}
      title={title}
      sx={{ display: "flex", overflow: "hidden", borderRadius: "9px", border: "1px solid var(--sla-border)", opacity: disabled ? 0.5 : 1 }}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <Box
            key={String(o.value)}
            component="button"
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            sx={{
              px: 1.5,
              py: 0.75,
              fontSize: 12,
              fontWeight: 600,
              border: "none",
              cursor: disabled ? "not-allowed" : "pointer",
              borderLeft: i > 0 ? "1px solid var(--sla-border)" : "none",
              ...(variant === "solid"
                ? { bgcolor: active ? "var(--sla-primary)" : "var(--sla-card)", color: active ? "var(--sla-contrast-text)" : "var(--sla-fg2)" }
                : {
                    fontWeight: 500,
                    bgcolor: active ? "color-mix(in srgb, var(--sla-primary) 12%, transparent)" : "transparent",
                    color: active ? "var(--sla-fg)" : "var(--sla-fg2)",
                    boxShadow: active ? "inset 0 0 0 1px var(--sla-primary)" : "none",
                  }),
            }}
          >
            {o.label}
          </Box>
        );
      })}
    </Box>
  );
}
