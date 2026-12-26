import { shortDocumentId } from "@/lib/hub-paths";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";

type Prefetch = (href: string, options: { kind: PrefetchKind }) => void;

export const DESKTOP_NOTE_MEDIA = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";

function canWarmRoute() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return window.matchMedia?.(DESKTOP_NOTE_MEDIA).matches &&
    document.visibilityState === "visible" && navigator.onLine &&
    !connection?.saveData && !connection?.effectiveType?.includes("2g");
}

// Share a small request budget between the tree, shortcuts and search. Next owns
// the route cache. This map holds only URLs and never stores document contents.
const recent = new Map<string, number>();

export function scheduleNotePrefetch(workspaceId: string, href: string, prefetch: Prefetch, anchor?: HTMLAnchorElement) {
  if (!canWarmRoute()) return;
  const url = new URL(href, location.origin);
  const prefix = `/w/${workspaceId}/knowledge/`;
  const scoped = url.pathname.startsWith(prefix) && /^[^/]+\/[^/]+$/.test(url.pathname.slice(prefix.length));
  if (url.origin !== location.origin || (!scoped && !shortDocumentId(url.pathname))) return;

  const path = url.pathname + url.search;
  const timer = setTimeout(() => {
    // Prefetching the current page can cache a full revision from before a save.
    if (!canWarmRoute() || url.pathname === location.pathname) return;
    if (anchor && (!anchor.isConnected || anchor.href !== url.href || !anchor.hasAttribute("data-note-prefetch"))) return;
    const now = Date.now();
    for (const [key, time] of recent) if (now - time >= 10_000) recent.delete(key);
    if (recent.has(path) || recent.size >= 8) return;
    recent.set(path, now);
    // The imperative router defaults to FULL. Use the same partial loading
    // boundary as an automatic Link prefetch, leaving the note read to navigation.
    prefetch(path, { kind: PrefetchKind.AUTO });
  }, 120);
  return () => clearTimeout(timer);
}

function noteLink(target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const selector = "a[data-note-prefetch]";
  // Arrow navigation focuses the row itself. Never select a folder's first descendant.
  return target.closest<HTMLAnchorElement>(selector) ??
    (target.matches('[role="treeitem"]') ? target.querySelector<HTMLAnchorElement>(`:scope > ${selector}`) : null);
}

// Delegate to cover portal menus without registering a listener per document.
export function listenForNoteIntent(workspaceId: string, prefetch: Prefetch) {
  let current: HTMLAnchorElement | null = null;
  let cancel: (() => void) | undefined;
  function reset() {
    cancel?.();
    cancel = undefined;
    current = null;
  }
  function enter(event: PointerEvent | FocusEvent) {
    if ("pointerType" in event && (event.pointerType !== "mouse" || event.buttons)) return;
    const link = noteLink(event.target);
    if (!link || link === current) return;
    reset();
    current = link;
    cancel = scheduleNotePrefetch(workspaceId, link.href, prefetch, link);
  }
  function leave(event: PointerEvent | FocusEvent) {
    if (current && noteLink(event.target) === current && noteLink(event.relatedTarget) !== current) reset();
  }
  const controller = new AbortController();
  const options = { signal: controller.signal };
  document.addEventListener("pointerover", enter, options);
  document.addEventListener("pointerout", leave, options);
  document.addEventListener("focusin", enter, options);
  document.addEventListener("focusout", leave, options);
  document.addEventListener("dragstart", reset, options);
  document.addEventListener("visibilitychange", reset, options);
  window.addEventListener("blur", reset, options);
  window.addEventListener("kh:workspace-mutation", reset, options);
  return () => {
    reset();
    controller.abort();
  };
}
