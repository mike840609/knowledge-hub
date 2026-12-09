"use client";

import type { ReactNode } from "react";
import { Select } from "@/components/ui/select";
import { CopyCodeButton } from "../copy-code-button";
import { codeRuns, HIGHLIGHT_LANGUAGES, MAX_HIGHLIGHT_DOCUMENT_CHARS } from "../code-highlight";
import type { CodeColour } from "./code-colour";
import { MarkdownRenderer } from "../markdown-renderer";

/** Loaded only by an existing inline document, never by the new-note composer. */
export function InlineCodePreview({ code, language }: { code: string; language: string }) {
  let longest = 2;
  for (const match of code.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  const fence = "`".repeat(longest + 1);
  return <MarkdownRenderer markdown={`${fence}${language}\n${code}\n${fence}`} />;
}

/** The editor's colour for code as it is typed: the reader's highlighter and limits (live code block spec, decision 2). */
export const codeColour: CodeColour = { runs: codeRuns, maxDocumentChars: MAX_HIGHLIGHT_DOCUMENT_CHARS };

/** Plain text first, then what the reader's highlighter registers (code-highlight.ts); a fence naming anything else keeps its own entry, so opening the field never loses it. */
const LANGUAGE_NAMES = Object.keys(HIGHLIGHT_LANGUAGES).sort();
export function CodeLanguageField({ language, onChange }: { language: string; onChange: (language: string) => void }) {
  const known = language === "" || LANGUAGE_NAMES.includes(language);
  return (
    <label className="mr-2 inline-flex items-center gap-1 text-caption text-kh-text-muted">
      Language
      <Select size="sm" value={language} onChange={event => onChange(event.target.value)} className="text-caption">
        <option value="">Plain text</option>
        {!known && <option value={language}>{language}</option>}
        {LANGUAGE_NAMES.map(name => <option key={name} value={name}>{name}</option>)}
      </Select>
    </label>
  );
}

/** The corner over a block's code in the editor, where the reader shows the language and Copy (live code block spec, decision 4). */
export function CodeCorner({ code, language, onLanguage, children }: { code: string; language: string; onLanguage: (language: string) => void; children?: ReactNode }) {
  return <CopyCodeButton text={code} leading={<><CodeLanguageField language={language} onChange={onLanguage} />{children}</>} />;
}
