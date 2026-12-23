"use client";

import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/** Typing pause before the URL follows the fields. */
const LIVE_SEARCH_DEBOUNCE_MS = 250;

/** The fields are uncontrolled, so what an address asks for is written into them. */
function fill(form: HTMLFormElement, values: [string, string][]) {
  for (const [name, value] of values) {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = value !== "";
    else if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value;
  }
}

/** What a search is without this parameter: a list's first choice, and nothing in any other field. */
function unset(form: HTMLFormElement, name: string) {
  const field = form.elements.namedItem(name);
  return field instanceof HTMLSelectElement ? field.options[0]?.value ?? "" : "";
}

/**
 * The enclosing GET form searches as the reader types: the fields become the URL, so a search stays
 * shareable, and without JavaScript the form still submits as a plain GET. Enter (a submit) searches at once.
 */
function useLiveSearch(ref: RefObject<HTMLElement | null>, applied?: Record<string, string>) {
  const router = useRouter();
  /** What the page shows, and the searches sent whose answers have not come back. */
  const shown = useRef<string | null>(null);
  const sent = useRef<string[]>([]);
  const names = useRef<string[]>([]);
  const appliedKey = applied ? JSON.stringify(Object.entries(applied)) : null;

  // Without this, a link that changes the search would leave the old value in the field, and the next
  // keystroke would send it again. An address the reader's own typing did not ask for resets them; an
  // answer to that typing never does, however late, because they may have typed more since.
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form || !appliedKey) return;
    const values: [string, string][] = JSON.parse(appliedKey);
    names.current = values.map(([name]) => name);
    const first = shown.current === null;
    const same = shown.current === appliedKey;
    shown.current = appliedKey;
    if (first || same) return;
    const answered = sent.current.indexOf(appliedKey);
    if (answered >= 0) {
      sent.current = sent.current.slice(answered + 1);
      return;
    }
    sent.current = [];
    fill(form, values);
  }, [ref, appliedKey]);

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    let timer: number | undefined;
    const search = () => {
      window.clearTimeout(timer);
      const params = new URLSearchParams();
      for (const [name, value] of new FormData(form)) {
        if (typeof value === "string" && value !== "") params.append(name, value);
      }
      if (shown.current !== null) {
        const key = JSON.stringify(names.current.map((name) => [name, params.get(name) ?? ""]));
        if (sent.current.length || key !== shown.current) sent.current.push(key);
      }
      // Only the fields travel, so a new query starts again at page 1.
      router.replace(`${form.getAttribute("action")}${params.size ? `?${params}` : ""}`, { scroll: false });
    };
    let composing = false;
    const start = () => { composing = true; window.clearTimeout(timer); };
    const end = () => { composing = false; window.clearTimeout(timer); timer = window.setTimeout(search, LIVE_SEARCH_DEBOUNCE_MS); };
    const later = (event: Event) => {
      window.clearTimeout(timer);
      if (composing || (event as InputEvent).isComposing) return;
      // A native choice is made in one act, so it applies at once; only typing waits for a pause.
      const target = event.target;
      if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && (target.type === "checkbox" || target.type === "radio"))) {
        search();
        return;
      }
      timer = window.setTimeout(search, LIVE_SEARCH_DEBOUNCE_MS);
    };
    const now = (event: Event) => {
      event.preventDefault();
      if (composing) return;
      const query = form.querySelector<HTMLInputElement>("#search-q")?.value;
      if (query) window.dispatchEvent(new CustomEvent("kh:search-used", { detail: query }));
      search();
    };
    // A link to another search is followed by the fields at once, not when its page arrives: what is typed
    // meanwhile then starts from that search. Whatever was sent before it is no longer waited for, because a
    // search that was typed and undone is never answered, and would pass this link's answer off as its own.
    const follow = (event: MouseEvent) => {
      if (shown.current === null || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target || link.origin !== window.location.origin || link.pathname !== new URL(form.action).pathname) return;
      window.clearTimeout(timer);
      const params = new URLSearchParams(link.search);
      const values = names.current.map((name): [string, string] => [name, params.get(name) || unset(form, name)]);
      fill(form, values);
      const key = JSON.stringify(values);
      sent.current = key === shown.current ? [] : [key];
    };
    const back = () => { window.clearTimeout(timer); sent.current = []; };
    document.addEventListener("click", follow, true);
    window.addEventListener("popstate", back);
    form.addEventListener("compositionstart", start);
    form.addEventListener("compositionend", end);
    form.addEventListener("input", later);
    form.addEventListener("submit", now);
    form.dataset.liveSearchReady = "true";
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", follow, true);
      window.removeEventListener("popstate", back);
      form.removeEventListener("compositionstart", start);
      form.removeEventListener("compositionend", end);
      form.removeEventListener("input", later);
      form.removeEventListener("submit", now);
      delete form.dataset.liveSearchReady;
    };
  }, [ref, router]);
}

/**
 * Live search for a form with several text fields. Such a form ignores Enter unless it has a submit button,
 * so there is one, out of sight; it is seen only without JavaScript, where nothing applies by itself.
 * `applied` is what the page shows, by field name, so the fields follow a link that changes the search.
 */
export function LiveSearchSubmit({ applied }: { applied: Record<string, string> }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLiveSearch(ref, applied);
  return (
    <>
      <button ref={ref} type="submit" tabIndex={-1} className="sr-only">Search</button>
      <noscript><Button type="submit" size="lg">Search</Button></noscript>
    </>
  );
}

/**
 * The same live search with no button at all, for a filter row with one text field or none: what is typed or chosen applies
 * by itself. Enter still applies at once, because a form whose only text field is that one submits on Enter
 * without a button.
 */
export function LiveSearch() {
  const ref = useRef<HTMLSpanElement>(null);
  useLiveSearch(ref);
  return <span ref={ref} hidden />;
}

/**
 * A choice that is not typed (a `SelectMenu`) fires no `input` event, and its hidden field takes the new
 * value only when React commits it. Commit first, then search, so the form is read with the value just chosen.
 */
export function applyAndSearch(form: HTMLFormElement | null, apply: () => void) {
  flushSync(apply);
  form?.requestSubmit();
}
