// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { holdReadingPlace } from "@/components/knowledge/review-rail-mode";

/** What scrolls differs: a document's own pane, or, for a share read in the Hub, the shell's. */
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

it.each([
  ["a document's pane", '<main id="kh-workspace-main"><div class="kh-document-pane" data-scrolls>', "</div></main>"],
  ["a share read in the Hub", '<main id="kh-workspace-main" data-scrolls><div class="kh-share-page">', "</div></main>"],
])("holds the paragraph being read where it is when the comments open: %s", (_, before, after) => {
  document.body.innerHTML = `${before}<div class="kh-review-document" style="--review-rail: inline"><div data-reading><article data-review-document><p data-review-path="0">Read</p></article></div></div>${after}`;
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame));
  const scroller = document.querySelector<HTMLElement>("[data-scrolls]")!;
  scroller.scrollTop = 300;
  const paragraph = vi.spyOn(document.querySelector("p")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 200, 600, 40));
  holdReadingPlace(document.querySelector<HTMLElement>("[data-reading]"));
  // The outline is above the article now, and the text wraps again.
  paragraph.mockReturnValue(new DOMRect(0, 260, 600, 40));
  frames[0](0);
  expect(scroller.scrollTop).toBe(360);
});
