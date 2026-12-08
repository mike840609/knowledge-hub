"use client";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";

/** What the dot means, said on hover: a bare dot explains nothing to someone who never learned it. */
const MEANING: Record<string, string> = {
  saved: "Saved. Changes are saved automatically as you type.",
  pending: "Saving your changes…",
  saving: "Saving your changes…",
  error: "Not saved yet. See the message on the page.",
  recovery: "Recovered changes. See the message on the page.",
};

/**
 * A quiet save state that is always answerable. The dot is the durable fact (muted when
 * saved, primary while saving, red after a failure); a word appears only when it adds
 * something — a save slower than 300ms, its confirmation, or a failure — so a fast save
 * still feels like writing rather than waiting. The slot keeps its width, and on a phone
 * the dot alone carries the state; the error's full sentence stays in the page.
 */
export function AutosaveIndicator({ state, attention }: { state: string; attention?: string }) {
  const [message, setMessage] = useState("");
  const shown = useRef(false);
  // A save after a failure or a recovered draft gets its confirmation even when the retry itself is fast.
  const afterFailure = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (attention) {
      if (state === "error" || state === "recovery") afterFailure.current = true;
      shown.current = false;
      setMessage("");
    } else if (state === "saving") {
      setMessage("");
      timer = setTimeout(() => { shown.current = true; setMessage("Saving…"); }, 300);
    } else if (state === "saved") {
      if (shown.current || afterFailure.current) {
        afterFailure.current = false;
        setMessage("Saved");
        timer = setTimeout(() => { shown.current = false; setMessage(""); }, 2000);
      } else {
        setMessage("");
      }
    } else {
      shown.current = false;
      setMessage("");
    }
    return () => clearTimeout(timer);
  }, [state, attention]);
  const status = attention ?? message;
  const dot = state === "saved" ? "bg-kh-text-faint"
    : state === "error" ? "bg-kh-danger-solid"
      : state === "recovery" ? "bg-kh-warning"
        : state === "saving" || state === "pending" ? "bg-kh-primary"
          : "bg-transparent";
  const tone = attention ? (state === "recovery" ? "text-kh-warning" : "text-kh-danger") : "text-kh-text-muted";
  const meaning = MEANING[state];
  const slot = <span className={`inline-flex w-20 items-center justify-end gap-1.5 text-right text-caption transition-colors duration-120 ease-out max-sm:w-2 ${tone}`}>
    <span aria-hidden="true" data-autosave-dot className={`size-1.5 shrink-0 rounded-full ${dot}`} />
    {/* The status region holds only what changed, so a routine save does not announce "Saved" after every pause. */}
    <span role="status" aria-live="polite" data-autosave-status={state} className="min-w-0 truncate text-right">
      <span data-autosave-text className={`block truncate ${status ? "max-sm:sr-only" : "sr-only"}`}>{status}</span>
    </span>
    {/* The persistent word is readable to AT, but outside the live region: it is a fact, not an event. */}
    {state === "saved" ? <span data-autosave-persistent className="sr-only">Saved</span> : null}
  </span>;
  // A hint only: the status region above is what assistive technology reads.
  return meaning ? <Tooltip label={meaning}>{slot}</Tooltip> : slot;
}
