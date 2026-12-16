// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listenForNoteIntent } from "@/components/knowledge/note-prefetch";

const prefetch = vi.fn();
let sequence = 0;
let dispose: () => void;
let link: HTMLAnchorElement;
const enter = () => link.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  history.replaceState(null, "", "/w/w/knowledge/src/here");
  document.body.innerHTML = '<li role="treeitem" tabindex="0"><a href="/w/w/knowledge/src/next" data-note-prefetch>Next</a></li>';
  link = document.querySelector("a")!;
  link.href += ++sequence;
  dispose = listenForNoteIntent("w", prefetch);
});

afterEach(() => {
  dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  prefetch.mockClear();
});

it("waits for sustained intent and leaves the final document read to navigation", () => {
  enter();
  vi.advanceTimersByTime(119);
  expect(prefetch).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(prefetch).toHaveBeenCalledWith(link.pathname, { kind: "auto" });
  enter();
  vi.advanceTimersByTime(500);
  expect(prefetch).toHaveBeenCalledTimes(1);
});

it("cancels passing hovers and warms a tree row reached by the keyboard", () => {
  enter();
  link.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
  vi.advanceTimersByTime(200);
  expect(prefetch).not.toHaveBeenCalled();
  link.parentElement!.focus();
  vi.advanceTimersByTime(120);
  expect(prefetch).toHaveBeenCalledTimes(1);
});

it("drops pending work after a mutation, removal or unmount", () => {
  enter();
  window.dispatchEvent(new Event("kh:workspace-mutation"));
  vi.advanceTimersByTime(200);
  enter();
  link.remove();
  vi.advanceTimersByTime(200);
  document.body.append(link);
  enter();
  dispose();
  vi.advanceTimersByTime(200);
  expect(prefetch).not.toHaveBeenCalled();
});

it("skips touch, the current document, different workspaces and external links", () => {
  link.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "touch" }));
  vi.advanceTimersByTime(200);
  for (const href of [location.pathname + "?revision=1", "/w/elsewhere/knowledge/src/next", "https://example.org/w/w/knowledge/src/next"]) {
    link.href = href;
    enter();
    vi.advanceTimersByTime(200);
  }
  expect(prefetch).not.toHaveBeenCalled();
});

it("cancels if the network becomes metered or the row becomes selected", () => {
  enter();
  vi.stubGlobal("navigator", { onLine: true, connection: { saveData: true } });
  vi.advanceTimersByTime(200);
  vi.stubGlobal("navigator", { onLine: true });
  link.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
  enter();
  link.removeAttribute("data-note-prefetch");
  vi.advanceTimersByTime(200);
  expect(prefetch).not.toHaveBeenCalled();
});

it("bounds repeated and distinct requests during rapid browsing", () => {
  vi.advanceTimersByTime(10_001);
  for (let i = 0; i < 12; i++) {
    link.href = "/w/w/knowledge/src/limit-" + i;
    enter();
    vi.advanceTimersByTime(120);
    link.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
  }
  expect(prefetch).toHaveBeenCalledTimes(8);
  vi.advanceTimersByTime(10_001);
  enter();
  vi.advanceTimersByTime(120);
  expect(prefetch).toHaveBeenCalledTimes(9);
});
