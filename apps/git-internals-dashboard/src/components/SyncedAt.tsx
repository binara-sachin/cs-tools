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

import { Box } from "@mui/material";
import { RelativeTime } from "@components/RelativeTime";
import { useNow } from "@lib/now";

const HOUR_MS = 3_600_000;
export const STALE_AFTER_MS = 6 * HOUR_MS;
export const VERY_STALE_AFTER_MS = 24 * HOUR_MS;

interface SyncedAtProps {
  /** undefined while the overview has not loaded (nothing is shown); null once loaded with no sync yet. */
  lastSyncedOn: string | null | undefined;
}

/**
 * The time of the last sync of the dashboard's data, as relative text. It
 * warns as the data ages: older than 6 hours in the at-risk colour, older than
 * 24 hours in the violated colour and worded "Last synced".
 */
export function SyncedAt({ lastSyncedOn }: SyncedAtProps) {
  const now = useNow();
  if (lastSyncedOn === undefined) return null;

  const age = lastSyncedOn ? now - Date.parse(lastSyncedOn) : 0;
  const veryStale = age > VERY_STALE_AFTER_MS;
  const stale = age > STALE_AFTER_MS;
  const color = veryStale ? "var(--sla-violated)" : stale ? "var(--sla-at-risk)" : "var(--sla-fg3)";

  return (
    <Box component="span" title={stale ? "Data may be stale" : undefined} sx={{ fontSize: 12, color, whiteSpace: "nowrap" }}>
      {lastSyncedOn ? (
        <>
          {veryStale ? "Last synced" : "Synced"} <RelativeTime iso={lastSyncedOn} />
        </>
      ) : (
        "Not synced yet"
      )}
    </Box>
  );
}
