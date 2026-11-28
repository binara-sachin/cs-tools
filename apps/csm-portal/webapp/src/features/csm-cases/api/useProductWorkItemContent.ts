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

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ApiQueryKeys } from "@constants/apiConstants";
import { useBackendApi } from "@api/backend/client";
import type { ProductDiscussionContent } from "@features/csm-cases/types/productWorkItems";

/** Query key of one discussion's GitHub content. Its root differs from the detail's, so
 * invalidating or polling the detail never reaches it. */
export const productWorkItemContentKey = (id: string): readonly [string, string] =>
  [ApiQueryKeys.CSM_PRODUCT_WORK_ITEM_CONTENT, id] as const;

/** When the latest content request of each discussion started (read by the detail's delivery check). */
export const contentFetchStartedAt = new Map<string, number>();

/**
 * What lives on GitHub (description, parsed issue facts, comments), via
 * `GET /product-work-items/{id}/content`. Read live, so it can fail (503
 * `github_unavailable`) while the detail still loads. It never polls: it is
 * refetched on mount once stale, on a manual refresh, and when a queued write is seen
 * delivered (see `useProductWorkItem`). `enabled` is false until the detail of the same
 * discussion has loaded, so an unknown or forbidden discussion never requests it.
 */
export function useProductWorkItemContent(
  id: string | undefined,
  enabled = true,
): UseQueryResult<ProductDiscussionContent, Error> {
  const api = useBackendApi();

  return useQuery<ProductDiscussionContent, Error>({
    queryKey: productWorkItemContentKey(id ?? ""),
    queryFn: async (): Promise<ProductDiscussionContent> => {
      contentFetchStartedAt.set(id as string, Date.now());
      const content = await api.get<ProductDiscussionContent>(
        `/product-work-items/${encodeURIComponent(id as string)}/content`,
      );
      // The client turns a 404 into null; for the content that is an error to show.
      if (!content) throw new Error("This discussion's GitHub content was not found.");
      return content;
    },
    enabled: !!id && enabled,
    staleTime: 30_000,
    // A remount inside the 30 s freshness window (tab switch, return to the page) reads nothing.
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });
}
