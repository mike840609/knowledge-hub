"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Outcome = "copied" | "failed" | null;

const OUTCOME_SHOWN_MS = 1500;
/** A refusal that says what to do instead stays long enough to be read. */
const FAILURE_HINT_SHOWN_MS = 8000;

/**
 * The code as the author wrote it. A `<pre>` holds the code and the newline Markdown puts after
 * it; nobody who copies a block wants that newline pasted into a terminal.
 */
export function codeAsWritten(text: string): string {
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/**
 * Copies the code block it sits in. It reads the text from the page when it is clicked, rather than
 * being handed it: a prop would send every block's code a second time, in the page's data, to
 * spare one lookup. `textContent` is the code without the colour — the spans hold the same text.
 *
 * It stands alone. A shared page (`/s/:token`) has no app shell, so there is no toast to use, and
 * the outcome is said here, in words, in a live region: "Copied", or "Could not copy" when the
 * browser refuses (permission, or a page that is not a secure context). Neither throws.
 *
 * `language` is the fence's word as written, shown before it; nothing when the fence names none.
 *
 * `text`, when given, is copied instead of what the page shows, and `label` names the button. The
 * Agents page uses both: its setup line is shown with the token masked, and the secret lives in
 * client state only, never in the page's text (2026-12-05-agents-setup-line-design.md).
 *
 * `failureHint`, when given, follows "Could not copy." and is shown longer: what to do by hand, where
 * what is on the page is not what the button copies.
 *
 * `leading`, when given, takes the language's place: the editor's language field (live code block spec, decision 4).
 */
export function CopyCodeButton({ language, text, label = "Copy code", failureHint, leading }: { language?: string; text?: string; label?: string; failureHint?: string; leading?: ReactNode }) {
  const [outcome, setOutcome] = useState<Outcome>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const pre = event.currentTarget.closest("[data-code-block]")?.querySelector("pre");
    const value = text ?? (pre ? codeAsWritten(pre.textContent ?? "") : undefined);
    let result: Outcome = "failed";
    if (value !== undefined) {
      try {
        await navigator.clipboard.writeText(value);
        result = "copied";
      } catch {
        // Refused, or there is no clipboard here: said below, not thrown.
      }
    }
    setOutcome(result);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOutcome(null), result === "failed" && failureHint ? FAILURE_HINT_SHOWN_MS : OUTCOME_SHOWN_MS);
  }

  return (
    // Opaque, so a long line scrolling under the corner does not show through the icon. Not printed: a page is.
    <div data-code-corner className="absolute right-1.5 top-1.5 flex items-center rounded-md bg-kh-bg-subtle print:hidden">
      {leading}
      {!leading && language && (
        <span title={language} className="max-w-[8rem] truncate pl-1.5 font-mono text-caption text-kh-text-muted">
          {language}
        </span>
      )}
      <span aria-live="polite" className={`text-caption ${failureHint && outcome === "failed" ? "w-max max-w-[16rem] text-right" : "whitespace-nowrap"} ${outcome === "failed" ? "text-kh-danger" : "text-kh-text-muted"} ${outcome ? "pl-1.5" : ""}`}>
        {outcome === "copied" ? "Copied" : outcome === "failed" ? (failureHint ? `Could not copy. ${failureHint}` : "Could not copy") : ""}
      </span>
      <Button variant="ghost" size="sm" icon aria-label={label} onClick={copy}>
        {outcome === "copied" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      </Button>
    </div>
  );
}
