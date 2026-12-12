// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { DocumentPosition, readPosition, savePosition } from "@/components/knowledge/document-position";
import { requestMatch, takeMatch } from "@/components/search/search-arrival";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, "", "/");
});

it("restores a user's scroll after a remount and gives an explicit heading priority", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let frame = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const pane = document.createElement("div");
  pane.className = "kh-document-pane";
  const root = createRoot(pane);
  function show(id: string) {
    act(() => root.render(<DocumentPosition key={id} documentId={id} userId="u" />));
    frame();
  }
  show("a");
  pane.scrollTop = 912;
  pane.dispatchEvent(new Event("scroll"));
  show("b");
  expect(pane.scrollTop).toBe(0);
  show("a");
  expect(pane.scrollTop).toBe(912);
  show("b");
  history.replaceState(null, "", "#topic");
  show("a");
  expect(pane.scrollTop).toBe(0);
  act(() => root.unmount());
});

it("consumes search terms once, only in their destination", () => {
  requestMatch("note", ["測試"]);
  expect(takeMatch("other")).toBeUndefined();
  expect(takeMatch("note")).toEqual(["測試"]);
  expect(takeMatch("note")).toBeUndefined();
});

it("tolerates denied browser storage", () => {
  vi.stubGlobal("localStorage", undefined);
  savePosition("reading", 22);
  expect(readPosition("reading")).toBe(0);
});

it.each(["stand-in", "editor"])("keeps a scroll made on the %s before the first restoration frame", phase => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let frame = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const pane = document.createElement("div");
  pane.className = "kh-document-pane";
  const root = createRoot(pane);
  savePosition("kh:reading:u:note", 120);
  const render = (ready: boolean) => act(() => root.render(<DocumentPosition documentId="note" userId="u" ready={ready} />));
  render(phase === "editor");
  // The browser can deliver the scroll event after the animation frame.
  pane.scrollTop = 400;
  if (phase === "stand-in") render(true);
  frame();
  expect(pane.scrollTop).toBe(400);
  act(() => root.unmount());
  expect(readPosition("kh:reading:u:note")).toBe(400);
});
