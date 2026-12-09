"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { CopyCodeButton } from "../copy-code-button";
import { codeCost, codeRuns, HIGHLIGHT_LANGUAGES, MAX_HIGHLIGHT_DOCUMENT_CHARS } from "../code-highlight";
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
export const codeColour: CodeColour = { runs: codeRuns, cost: codeCost, maxDocumentChars: MAX_HIGHLIGHT_DOCUMENT_CHARS };

/** The highlighter's languages, offered as the field is typed (live code block spec, decision 8). */
const LANGUAGE_NAMES = Object.keys(HIGHLIGHT_LANGUAGES).sort();
const PLAIN = "Plain text";
/** A fence's info word: what Markdown can keep after the backticks and read back as the language. */
const FENCE_WORD = /^[A-Za-z0-9+#._-]{1,32}$/;

/**
 * The language, typed (decision 8): a text field the browser offers the highlighter's languages in as it is typed
 * (`<datalist>`). At rest it reads as the reader's label does. A value is taken on Enter, on picking a suggestion or on
 * leaving the field; a word a fence cannot hold is not written, and the field shows the language again. Escape puts it
 * back. Enter and Escape return to the code (`onChange` with no language only does that). Without `onChange` the
 * document cannot be written, and the field only reads.
 */
export function CodeLanguageField({ language, onChange }: { language: string; onChange?: (language?: string) => void }) {
  const list = useId();
  const [draft, setDraft] = useState<string | null>(null);
  // Set when Enter or Escape has settled the field: the blur that follows must not take the draft again.
  const settled = useRef(false);
  const shown = draft ?? (language || PLAIN);
  const take = (value: string) => {
    setDraft(null);
    const word = value.trim();
    const next = word === "" || word.toLowerCase() === PLAIN.toLowerCase() ? "" : FENCE_WORD.test(word) ? word : null;
    return next;
  };
  return (
    <>
      <input
        aria-label="Language"
        list={list}
        value={shown}
        readOnly={!onChange}
        // One character more than the word: `size` counts characters across the box, and the padding takes some of them.
        size={Math.max(4, Math.min(shown.length, 16)) + 1}
        spellCheck={false}
        autoComplete="off"
        className="kh-focus-ring h-6 rounded-md border border-transparent bg-transparent px-1.5 text-right font-mono text-caption text-kh-text-muted hover:border-kh-border-strong focus:border-kh-focus focus:bg-kh-bg focus:text-left focus:text-kh-text"
        onFocus={event => { settled.current = false; event.currentTarget.select(); }}
        onChange={event => {
          const value = event.target.value;
          // A suggestion picked from the list is taken at once; typing only changes the draft.
          const picked = (event.nativeEvent as InputEvent).inputType === "insertReplacementText" || !("inputType" in event.nativeEvent);
          if (picked && (value === PLAIN || LANGUAGE_NAMES.includes(value))) {
            settled.current = true;
            const next = take(value);
            if (next !== null) onChange?.(next);
          } else setDraft(value);
        }}
        onKeyDown={event => {
          if (event.key === "Enter") {
            event.preventDefault();
            settled.current = true;
            onChange?.(take(event.currentTarget.value) ?? undefined);
          } else if (event.key === "Escape") {
            event.preventDefault();
            settled.current = true;
            setDraft(null);
            onChange?.();
          }
        }}
        onBlur={event => {
          if (settled.current) return;
          const next = take(event.currentTarget.value);
          if (next !== null && next !== language) onChange?.(next);
        }}
      />
      <datalist id={list}>
        <option value={PLAIN} />
        {LANGUAGE_NAMES.map(name => <option key={name} value={name} />)}
      </datalist>
    </>
  );
}

/** The corner over a block's code in the editor, where the reader shows the language and Copy (live code block spec, decision 4). */
export function CodeCorner({ code, language, onLanguage, children }: { code: string; language: string; onLanguage?: (language?: string) => void; children?: ReactNode }) {
  return <CopyCodeButton text={code} leading={<><CodeLanguageField language={language} onChange={onLanguage} />{children}</>} />;
}
