// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useImageDropLine } from "@/components/knowledge/use-image-drop-line";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let dropLine: ReturnType<typeof useImageDropLine>;
const line = () => document.querySelector(".kh-image-drop-line");

beforeEach(async () => {
  document.body.innerHTML = '<nav></nav><section><div id="text"><textarea></textarea></div></section><div id="root"></div>';
  root = createRoot(document.getElementById("root")!);
  function Host() {
    dropLine = useImageDropLine();
    return null;
  }
  await act(async () => root.render(<Host />));
  dropLine.show({ left: 10, top: 20, width: 300, height: 2 }, document.getElementById("text")!);
});
afterEach(async () => {
  dropLine.clear();
  await act(async () => root.unmount());
});

it("stays while something beside the text scrolls, as the tree does to show the open note", () => {
  document.querySelector("nav")!.dispatchEvent(new Event("scroll"));
  expect(line()).not.toBeNull();
});

it.each([
  ["the page", () => document],
  ["the pane that holds the text", () => document.querySelector("section")!],
  ["the Markdown field", () => document.querySelector("textarea")!],
])("goes when %s scrolls, until the next dragover says where it belongs", (_, scrolled) => {
  scrolled().dispatchEvent(new Event("scroll"));
  expect(line()).toBeNull();
});
