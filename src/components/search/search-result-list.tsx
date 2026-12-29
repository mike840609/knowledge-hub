"use client";

import { TooltipGroup } from "@/components/ui/tooltip";
import { useEffect, useRef, type KeyboardEvent } from "react";

import { handleRowPreviewKey } from "@/components/knowledge/row-preview-button";
import { isCompositionKey } from "@/lib/shortcut-keys";
import { SearchResultRow, type SearchResultHit } from "./search-result-row";
import { requestMatch } from "./search-arrival";

const ROW = "a[data-search-result]";

function plainKey(event: globalThis.KeyboardEvent) {
  return !event.defaultPrevented && !isCompositionKey(event)
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
}

/**
 * Arrow-key navigation over the results, matching the idiom the knowledge tree
 * and the ⌘K palette already use. The rows stay server-rendered — this only
 * moves focus, so Enter, ⌘-click and middle-click keep their native meaning.
 *
 * Links keep their natural tab stop rather than taking a roving tabindex: a
 * roving one would leave every row unreachable if this script never runs.
 */
export function SearchResultList({ hits, terms, includeArchived }: {
  hits: readonly (SearchResultHit & { archivedSource: boolean })[];
  terms: readonly string[];
  includeArchived: boolean;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const rows = () => Array.from(listRef.current?.querySelectorAll<HTMLAnchorElement>(ROW) ?? []);

  // ArrowDown out of the search field drops into the results, so the list is
  // reachable without tabbing past the scope and source selects.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "ArrowDown" || !plainKey(event)) return;
      if ((event.target as HTMLElement | null)?.id !== "search-q") return;
      const first = rows()[0];
      if (!first) return;
      event.preventDefault();
      first.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    // A row's preview button and its link share a position in the arrow-key order.
    const opener = event.target as HTMLElement;
    const current = opener.closest("li")?.querySelector<HTMLAnchorElement>(ROW);
    if (!current || event.defaultPrevented) return;
    const { document: documentId, peekSource: sourceId } = current.dataset;
    if (sourceId && documentId && handleRowPreviewKey(event, { documentId, sourceId })) return;
    if (!plainKey(event.nativeEvent)) return;
    const items = rows();
    const index = items.indexOf(current);
    const focusAt = (next: number) => {
      const target = items[next];
      if (target) {
        event.preventDefault();
        target.focus();
      }
    };
    switch (event.key) {
      case "ArrowDown":
        focusAt(index < 0 ? 0 : Math.min(index + 1, items.length - 1));
        break;
      case "ArrowUp":
        // Stepping up off the first row returns to the query, so the list and
        // the field behave as one control.
        if (index === 0) {
          const input = document.getElementById("search-q");
          if (input) {
            event.preventDefault();
            input.focus();
          }
          break;
        }
        focusAt(index < 0 ? 0 : index - 1);
        break;
      case "Home":
        focusAt(0);
        break;
      case "End":
        focusAt(items.length - 1);
        break;
      default:
        break;
    }
  }

  return (
    <TooltipGroup>
      <ul ref={listRef} aria-label="Search results" onKeyDown={handleKeyDown} onClickCapture={event => {
        if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const data = (event.target as Element).closest<HTMLElement>(ROW)?.dataset;
        if (!data) return;
        const query = new URLSearchParams(window.location.search).get("q");
        if (query) window.dispatchEvent(new CustomEvent("kh:search-used", { detail: query }));
        if (data.document && data.terms) requestMatch(data.document, JSON.parse(data.terms));
      }} className="-mx-3 flex flex-col gap-0.5">
        {hits.map(hit => (
          <SearchResultRow key={hit.documentId} hit={hit} terms={terms}
            includeArchived={includeArchived} archivedSource={hit.archivedSource} />
        ))}
      </ul>
    </TooltipGroup>
  );
}
