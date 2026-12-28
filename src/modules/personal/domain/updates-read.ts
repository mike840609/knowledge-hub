/**
 * Up to when a reader has cleared their folder updates (**Mark all read**). One moment for the whole My Space,
 * kept as a personal item: it says nothing was opened, so it is not reading progress
 * (docs/superpowers/specs/2026-12-28-ui-review-second-round-design.md §3).
 */
export const UPDATES_READ_KEY = "prefs:updates-read";

export function updatesReadThrough(value: Record<string, unknown> | null | undefined): Date | null {
  const through = typeof value?.through === "string" ? new Date(value.through) : null;
  return through && !Number.isNaN(through.getTime()) ? through : null;
}
