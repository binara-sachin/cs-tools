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
  $convertFromMarkdownString,
  $convertToMarkdownString,
  BOLD_ITALIC_STAR,
  BOLD_ITALIC_UNDERSCORE,
  BOLD_STAR,
  BOLD_UNDERSCORE,
  CODE,
  HEADING,
  INLINE_CODE,
  ITALIC_STAR,
  ITALIC_UNDERSCORE,
  LINK,
  ORDERED_LIST,
  QUOTE,
  STRIKETHROUGH,
  UNORDERED_LIST,
  type ElementTransformer,
  type Transformer,
} from "@lexical/markdown";
import { $isTableCellNode, $isTableNode, $isTableRowNode, TableCellNode, TableNode, TableRowNode } from "@lexical/table";

const escapeTableCell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/**
 * Export-only: a table is written as a GFM table (first row is the header). Import never matches
 * (GFM tables are not read back; pasted tables are handled by the paste path).
 */
const TABLE_EXPORT: ElementTransformer = {
  dependencies: [TableNode, TableRowNode, TableCellNode],
  export: (node) => {
    if (!$isTableNode(node)) return null;
    const lines: string[] = [];
    node.getChildren().forEach((row, index) => {
      if (!$isTableRowNode(row)) return;
      const cells = row.getChildren().filter($isTableCellNode).map((cell) => escapeTableCell(cell.getTextContent()));
      lines.push(`| ${cells.join(" | ")} |`);
      if (index === 0) lines.push(`| ${cells.map(() => "---").join(" | ")} |`);
    });
    return lines.join("\n");
  },
  regExp: /(?!)/,
  replace: () => {},
  type: "element",
};

/**
 * The GitHub-flavoured Markdown subset the Editor's Markdown mode reads and writes: only what
 * GitHub renders and our registered nodes support (no check lists, no highlight).
 * Order follows @lexical/markdown's own TRANSFORMERS: element, multiline element, text format, text match.
 */
export const GITHUB_MARKDOWN_TRANSFORMERS: Array<Transformer> = [
  HEADING,
  QUOTE,
  CODE,
  UNORDERED_LIST,
  ORDERED_LIST,
  INLINE_CODE,
  BOLD_ITALIC_STAR,
  BOLD_ITALIC_UNDERSCORE,
  BOLD_STAR,
  BOLD_UNDERSCORE,
  STRIKETHROUGH,
  ITALIC_STAR,
  ITALIC_UNDERSCORE,
  LINK,
  TABLE_EXPORT,
];

/*
 * shouldPreserveNewLines = false: Lexical then treats a single newline inside a paragraph in the
 * Markdown source as a line break (GitHub issue comments render a single newline as a line break) and each
 * paragraph is separated by a blank line on export, so import -> export -> import is stable.
 * Must be called inside editor.update() / editor.read().
 */
export function $exportEditorMarkdown(): string {
  return $convertToMarkdownString(GITHUB_MARKDOWN_TRANSFORMERS, undefined, false);
}

export function $importEditorMarkdown(markdown: string): void {
  $convertFromMarkdownString(markdown, GITHUB_MARKDOWN_TRANSFORMERS, undefined, false);
}
