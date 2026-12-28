import type { KeyboardEvent } from "react";
import { isCompositionKey } from "./shortcut-keys";

/**
 * Arrow keys move between primary row targets. A query above a checklist can
 * hand focus to the first enabled box. Read links stay in their own column.
 */
export function navigateListRows(event: KeyboardEvent<HTMLElement>, query?: HTMLInputElement | null) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
    || isCompositionKey(event.nativeEvent)) return;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const target = event.target as HTMLElement;
  const entering = target === query;
  if (entering && event.key !== "ArrowDown") return;
  const boxes = query && (entering || target.matches("input[type=checkbox]"));
  if (!boxes && target.closest("input, textarea, select, [contenteditable=true]")) return;
  const selector = boxes ? "input[type=checkbox]:enabled" : "[data-list-row]";
  const current = target.closest<HTMLElement>(selector);
  if (!current && !entering) return;
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(selector));
  const index = current ? rows.indexOf(current) : -1;
  const next = event.key === "ArrowDown" ? Math.min(index + 1, rows.length - 1)
    : event.key === "ArrowUp" ? Math.max(0, index - 1)
    : event.key === "Home" ? 0 : rows.length - 1;
  const destination = query && index === 0 && event.key === "ArrowUp" ? query : rows[next];
  if (destination) {
    event.preventDefault();
    destination.focus();
  }
}
