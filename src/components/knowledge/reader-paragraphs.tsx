"use client";

import { Fragment } from "react";

export type ParagraphRun = { first: number; lines: string[]; trailing: boolean };

// The server still renders every paragraph. Only the final text, its first
// review path and the trailing separator need to cross the RSC boundary.
export function ReaderParagraphs({ first, lines, trailing }: ParagraphRun) {
  return lines.map((line, index) => (
    <Fragment key={first + index}>
      <p data-review-path={first + index}>{line}</p>
      {trailing || index < lines.length - 1 ? "\n" : null}
    </Fragment>
  ));
}
