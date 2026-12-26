import { useEffect } from "react";

const WATCH: MutationObserverInit = { childList: true, subtree: true, characterData: true };

/** Whether something wrote a title, as against anything else changing in the head. */
const wroteTitle = (record: MutationRecord) =>
  (record.target instanceof Element ? record.target : record.target.parentElement)?.closest("title") != null
  || [...record.addedNodes].some((node) => node.nodeName === "TITLE");

/**
 * Names the tab `name · <app's name>` while the calling page is open, and gives it back when the page is left
 * (docs/superpowers/specs/2026-11-20-links-and-paste-design.md §2).
 *
 * Next streams the root layout's `<title>`, and React commits it whenever it lands, which can be after this
 * page's effects ran: React rewrites the document's first `<title>` (in the body, if the stream put it there) or
 * puts a new one in front. So the page holds the tab while it is open: a title written by anyone else is taken
 * as the app's name, and the page's name goes back in front of it.
 *
 * One caller at a time: two would each take the other's title for the app's name. The document page is keyed by
 * its document, so the one leaving has given the tab back before the next one names it.
 */
export function useTabTitle(name: string) {
  useEffect(() => {
    let app = document.title;
    let named: string | null = null;
    const observer = new MutationObserver(hold);
    function hold(records: MutationRecord[] = []) {
      if (document.title === named) {
        // Someone else's title, reading the same: a document called "Home" is left for Home. It is not ours to take back.
        if (records.some(wroteTitle)) app = named;
        return;
      }
      if (document.title) app = document.title;
      document.title = app ? `${name} · ${app}` : name;
      // As the browser reads it back, whitespace collapsed: compared with what was written, a name holding two
      // spaces would never match, and every change in the head would put the name in front once more.
      named = document.title;
      observer.observe(document.head, WATCH);
      const element = document.querySelector("title");
      if (element && !document.head.contains(element)) observer.observe(element, WATCH);
      // What is left to hear about is written by someone else.
      observer.takeRecords();
    }
    hold();
    return () => {
      hold(observer.takeRecords());
      observer.disconnect();
      if (document.title === named) document.title = app;
    };
  }, [name]);
}
