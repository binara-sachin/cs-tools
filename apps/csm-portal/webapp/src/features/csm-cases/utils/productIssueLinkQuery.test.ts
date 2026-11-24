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

import { describe, expect, it } from "vitest";
import { parseProductIssueLinkQuery } from "@features/csm-cases/utils/productIssueLinkQuery";

describe("parseProductIssueLinkQuery", () => {
  it("parses a full issue URL", () => {
    expect(parseProductIssueLinkQuery("https://github.com/wso2/product-is/issues/12")).toEqual({
      kind: "url",
      owner: "wso2",
      repository: "product-is",
      issueNumber: 12,
    });
  });

  it("parses a URL without a scheme, with a trailing slash, fragment or query", () => {
    const want = { kind: "url", owner: "wso2", repository: "product-is", issueNumber: 12 };
    expect(parseProductIssueLinkQuery("github.com/wso2/product-is/issues/12")).toEqual(want);
    expect(parseProductIssueLinkQuery("https://github.com/wso2/product-is/issues/12/")).toEqual(want);
    expect(
      parseProductIssueLinkQuery("https://github.com/wso2/product-is/issues/12#issuecomment-1"),
    ).toEqual(want);
    expect(parseProductIssueLinkQuery("https://github.com/wso2/product-is/issues/12?x=1")).toEqual(want);
  });

  it("treats a pull request URL as text", () => {
    const url = "https://github.com/wso2/product-is/pull/12";
    expect(parseProductIssueLinkQuery(url)).toEqual({ kind: "text", query: url });
  });

  it("parses repo#12 and owner/repo#12", () => {
    expect(parseProductIssueLinkQuery("product-is#12")).toEqual({
      kind: "ref",
      repository: "product-is",
      issueNumber: 12,
    });
    expect(parseProductIssueLinkQuery(" wso2/product-is#12 ")).toEqual({
      kind: "ref",
      owner: "wso2",
      repository: "product-is",
      issueNumber: 12,
    });
  });

  it("returns text for a PI number, words and a bare number", () => {
    expect(parseProductIssueLinkQuery("PI0000012")).toEqual({ kind: "text", query: "PI0000012" });
    expect(parseProductIssueLinkQuery("  login fails ")).toEqual({ kind: "text", query: "login fails" });
    expect(parseProductIssueLinkQuery("123")).toEqual({ kind: "text", query: "123" });
  });

  it("returns empty for blank input", () => {
    expect(parseProductIssueLinkQuery("   ")).toEqual({ kind: "empty" });
    expect(parseProductIssueLinkQuery("")).toEqual({ kind: "empty" });
  });
});
