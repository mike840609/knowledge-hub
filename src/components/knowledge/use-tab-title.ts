import { useEffect } from "react";

const WATCH: MutationObserverInit = { childList: true, subtree: true, characterData: true };

/**
 * Names the tab `name · <app's name>` while the calling page is open, and gives it back when the page is left
 * (docs/superpowers/specs/2026-11-20-links-and-paste-design.md §2).
 *
 * Next streams the root layout's `<title>`, and React commits it whenever it lands, which can be after this
 * page's effects ran: React rewrites the document's first `<title>` (in the body, if the stream put it there) or
 * puts a new one in front. So the page holds the tab while it is open: a title written by anyone else is taken
 * as the app's name, and the page's name goes back in front of it.
 */
export function useTabTitle(name: string) {
  useEffect(() => {
    let app = document.title;
    let named: string | null = null;
    const observer = new MutationObserver(hold);
    function hold() {
      if (document.title === named) return;
      if (document.title) app = document.title;
      named = app ? `${name} · ${app}` : name;
      document.title = named;
      observer.observe(document.head, WATCH);
      const element = document.querySelector("title");
      if (element && !document.head.contains(element)) observer.observe(element, WATCH);
    }
    hold();
    return () => {
      observer.disconnect();
      if (document.title === named) document.title = app;
    };
  }, [name]);
}
