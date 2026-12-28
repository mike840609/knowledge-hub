"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { buttonClasses } from "./button";

/**
 * A filter that needs fields rather than one press or one list: a button that opens a small panel of them.
 *
 * A `<details>`, not a popover primitive, because it is for a GET form that works without JavaScript: the
 * fields stay in the form whether the panel is open or not, and the browser opens it. With JavaScript it
 * also closes the way every other popover does. Panels that share a `group` open one at a time.
 *
 * `state` says in words that something in here is in force, and gives the button the selected look.
 * Below `sm` the panel spans the nearest positioned ancestor — the row — so no button's place in it can
 * push the panel off the screen.
 */
export function FilterPanel({ label, group, state, display = false, children }: {
  label: string;
  group: string;
  state?: string;
  /** How the list is arranged and what it includes, at the end of the row: `DisplayMenu`'s place and icon. */
  display?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const outside = (event: Event) => {
      if (details.open && !details.contains(event.target as Node)) details.open = false;
    };
    const close = () => {
      if (!details.open) return;
      details.open = false;
      details.querySelector("summary")?.focus();
    };
    const keys = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !details.open || event.isComposing) return;
      event.stopPropagation();
      close();
    };
    // A button near the end of its row would put the panel past it, and off a narrow window. The row is what
    // the panel is measured against, on a phone too, where the panel spans it and nothing has to move.
    const place = () => {
      const panel = details.lastElementChild as HTMLElement;
      panel.style.translate = "";
      const row = details.offsetParent;
      const over = details.open && row ? panel.getBoundingClientRect().right - row.getBoundingClientRect().right : 0;
      if (over > 0) panel.style.translate = `${-Math.ceil(over)}px`;
    };
    // Enter in a field submits: the panel has done its work, and is in the way of what was found.
    const form = details.closest("form");
    form?.addEventListener("submit", close);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    details.addEventListener("keydown", keys);
    details.addEventListener("toggle", place);
    return () => {
      form?.removeEventListener("submit", close);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      details.removeEventListener("keydown", keys);
      details.removeEventListener("toggle", place);
    };
  }, []);
  return (
    <details ref={ref} name={group} className={`sm:relative ${display ? "ml-auto" : ""}`}>
      <summary className={buttonClasses({ variant: state ? "soft" : "quiet", className: "select-none before:hidden max-sm:gap-1 max-sm:px-2" })}>
        {display ? <SlidersHorizontal size={14} aria-hidden="true" /> : null}
        <span>{label}{state ? <span className="sr-only">, {state}</span> : null}</span>
        {display ? null : <ChevronDown size={14} className="text-kh-text-muted" aria-hidden="true" />}
      </summary>
      <div className={`absolute inset-x-0 top-full z-20 mt-1.5 space-y-3 rounded-lg border border-kh-border bg-kh-bg p-3 shadow-popover sm:w-72 ${display ? "sm:left-auto" : "sm:right-auto"}`}>
        {children}
      </div>
    </details>
  );
}
