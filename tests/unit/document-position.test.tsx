// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { DocumentPosition, readPosition, savePosition } from "@/components/knowledge/document-position";
import { arrivalRanges, hasMatch, requestMatch, takeMatch } from "@/components/search/search-arrival";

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

it("does not measure a fresh stand-in and keeps a scroll before its editor arrives", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let frame = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const pane = document.createElement("div");
  pane.className = "kh-document-pane";
  const root = createRoot(pane);
  const measure = vi.spyOn(pane, "scrollTop", "get");
  act(() => root.render(<DocumentPosition documentId="new" userId="u" ready={false} />));
  expect(measure).not.toHaveBeenCalled();
  pane.scrollTop = 250;
  act(() => root.render(<DocumentPosition documentId="new" userId="u" ready />));
  frame();
  expect(pane.scrollTop).toBe(250);
  act(() => root.unmount());
  expect(readPosition("kh:reading:u:new")).toBe(250);
});

it("consumes search terms once, only in their destination", () => {
  requestMatch("note", ["測試"]);
  expect(takeMatch("other")).toBeUndefined();
  expect(hasMatch("note")).toBe(true);
  expect(takeMatch("note")?.terms).toEqual(["測試"]);
  expect(hasMatch("note")).toBe(false);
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

it("resumes at the selected search occurrence and falls back to the first match for changed text", () => {
  const ranges = ["A", "Find me", "Find me"].map(text => {
    const range = document.createRange();
    range.selectNodeContents(document.createTextNode(text));
    return range;
  });
  const hit = { text: "Find me", offset: 0, occurrence: 1 };
  requestMatch("note", ["Find"], hit);
  expect(arrivalRanges(ranges, takeMatch("note")?.hit)[0]).toBe(ranges[2]);
  expect(arrivalRanges(ranges, { ...hit, offset: 1 })).toBe(ranges);
});

it.each([true, false])("restores the saved offset on the first complete article (partial=%s)", partial => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let frame = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const pane = document.createElement("div");
  pane.className = "kh-document-pane";
  const root = createRoot(pane);
  savePosition("kh:reading:u:note", 5000);
  const render = (ready: boolean) => act(() => root.render(<DocumentPosition documentId="note" userId="u" ready={ready} partial={partial} />));
  render(false);
  expect(pane.scrollTop).toBe(partial ? 0 : 5000);
  render(true);
  frame();
  expect(pane.scrollTop).toBe(5000);
  act(() => root.unmount());
});

it("restores once, then records the passage brought back from Markdown without saving source offsets", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let frame = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const pane = document.createElement("div");
  pane.className = "kh-document-pane";
  const root = createRoot(pane);
  const key = "kh:reading:u:note";
  const render = (ready: boolean) => act(() => root.render(<DocumentPosition documentId="note" userId="u" ready={ready} />));
  savePosition(key, 600);
  render(true);
  frame();
  expect(pane.scrollTop).toBe(600);
  render(false);
  pane.scrollTop = 1200;
  pane.dispatchEvent(new Event("scroll"));
  expect(readPosition(key)).toBe(600);
  render(true);
  pane.scrollTop = 0;
  frame();
  expect(pane.scrollTop).toBe(0);
  act(() => root.unmount());
  expect(readPosition(key)).toBe(0);
});
