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

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { ApiQueryKeys } from "@constants/apiConstants";
import { useBackendApi } from "@api/backend/client";
import type {
  ProductIssueSearchRequest,
  ProductIssueSearchResponse,
  ProductIssueSummary,
} from "@features/csm-cases/types/productWorkItems";
import { parseProductIssueLinkQuery } from "@features/csm-cases/utils/productIssueLinkQuery";

export interface ProductIssueLinkScope {
  owner: string;
  repository: string;
}

/** What a link request names: a known work item, or a GitHub issue to register. */
export type LinkProductIssueInput =
  | { workItemId: string }
  | { owner: string; repository: string; issueNumber: number };

/** The server's own message for a failed request, else a generic sentence. */
export function productIssueLinkErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

/** Builds the search body for what was typed; null when there is nothing to search. */
export function buildProductIssueLinkSearch(
  text: string,
  scope: ProductIssueLinkScope | null,
): ProductIssueSearchRequest | null {
  const parsed = parseProductIssueLinkQuery(text);
  if (parsed.kind === "empty") return null;
  const pagination = { limit: 20, offset: 0 };
  if (parsed.kind === "text") {
    return {
      filters: { query: parsed.query, ...(scope ? { owner: scope.owner, repository: scope.repository } : {}) },
      pagination,
    };
  }
  const owner = parsed.owner ?? scope?.owner;
  return {
    filters: {
      ...(owner ? { owner } : {}),
      repository: parsed.repository,
      query: String(parsed.issueNumber),
    },
    pagination,
  };
}

/**
 * Type-ahead over `POST /product-work-items/search` for the link dialog.
 * The caller debounces `text`. A URL or `repo#n` searches that repository
 * whatever the scope.
 */
export function useSearchProductIssuesForLink(
  text: string,
  scope: ProductIssueLinkScope | null,
  enabled: boolean,
): UseQueryResult<ProductIssueSummary[], Error> {
  const api = useBackendApi();
  const body = buildProductIssueLinkSearch(text, scope);
  return useQuery<ProductIssueSummary[], Error>({
    queryKey: [ApiQueryKeys.CSM_PRODUCT_ISSUE_LINK_SEARCH, body],
    enabled: enabled && body !== null,
    queryFn: async (): Promise<ProductIssueSummary[]> => {
      const res = await api.post<ProductIssueSearchRequest, ProductIssueSearchResponse>(
        "/product-work-items/search",
        body as ProductIssueSearchRequest,
      );
      return res?.items ?? [];
    },
    staleTime: 10_000,
  });
}

/** Refetch what a link or unlink changes: the case's lists, the issue, the work note and tags. */
function useRefreshAfterLinkChange(caseId: string): () => void {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of [
      [ApiQueryKeys.CSM_CASE_PRODUCT_WORK_ITEMS],
      [ApiQueryKeys.CSM_PRODUCT_WORK_ITEM],
      [ApiQueryKeys.CSM_MY_WOC_PRODUCT_ISSUES],
      [ApiQueryKeys.CSM_CASE_COMMENTS, caseId],
      [ApiQueryKeys.CSM_CASE_ACTIVITIES, caseId],
      [ApiQueryKeys.CSM_CASE_DETAIL, caseId],
      [ApiQueryKeys.CSM_PRODUCT_ISSUE_LINK_SEARCH],
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
}

const casePath = (caseId: string): string =>
  `/cases/${encodeURIComponent(caseId)}/product-work-items`;

/** `POST /cases/{id}/product-work-items/links`: 201 created, 200 already linked. */
export function useLinkProductIssue(
  caseId: string,
): UseMutationResult<ProductIssueSummary | null, Error, LinkProductIssueInput> {
  const api = useBackendApi();
  const refresh = useRefreshAfterLinkChange(caseId);
  return useMutation({
    mutationFn: (input) =>
      api.post<LinkProductIssueInput, ProductIssueSummary>(`${casePath(caseId)}/links`, input),
    onSuccess: refresh,
  });
}

/** `DELETE /cases/{id}/product-work-items/{workItemId}/link` (409 for the originating case). */
export function useUnlinkProductIssue(
  caseId: string,
): UseMutationResult<void, Error, { workItemId: string }> {
  const api = useBackendApi();
  const refresh = useRefreshAfterLinkChange(caseId);
  return useMutation({
    mutationFn: ({ workItemId }) =>
      api.delete(`${casePath(caseId)}/${encodeURIComponent(workItemId)}/link`),
    onSuccess: refresh,
    // A 409 means the server state moved on; pick it up.
    onError: refresh,
  });
}
