// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ImageSources, LinkedImageScope, MarkdownImage } from "@/components/knowledge/markdown-image";
import { MarkdownRenderer } from "@/components/knowledge/markdown-renderer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const id = "019f0000-0000-7000-8000-000000000001";
const src = `/api/assets/${id}`;
const size = { width: 2560, height: 1440, copies: [320, 1080, 1680] };
const sizes = { [id]: size };
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); return container.querySelector("img")!; };

it("offers the sizes of an upload the page knows, and keeps the original as its address", async () => {
  const image = await render(<MarkdownRenderer markdown={`![Photo](${src} "Title")`} imageSizes={sizes} />);
  expect(image.getAttribute("src")).toBe(src);
  expect(image.getAttribute("srcset")).toBe(`${src}?w=320 320w, ${src}?w=1080 1080w, ${src}?w=1680 1680w, ${src} 2560w`);
  expect(image.getAttribute("sizes")).toBe("auto, (min-width: 860px) 812px, calc(100vw - 48px)");
  expect([image.getAttribute("width"), image.getAttribute("height"), image.getAttribute("loading"), image.title]).toEqual(["2560", "1440", "lazy", "Title"]);
});

it("draws an image it knows nothing about as before", async () => {
  for (const address of [src, `${src}?w=320`, "/assets/diagram.png"]) {
    const image = await render(<MarkdownRenderer markdown={`![Photo](${address})`} imageSizes={address === src ? undefined : sizes} />);
    expect(image.getAttribute("src")).toBe(address);
    for (const name of ["srcset", "sizes", "width", "height"]) expect(image.hasAttribute(name), `${address} ${name}`).toBe(false);
  }
});

it("sizes an image on a shared page through the same grant", async () => {
  const image = await render(<MarkdownRenderer markdown={`![Photo](${src})`} imageSizes={sizes} sharedImages={{ token: "Token", documentId: id }} />);
  expect(image.getAttribute("src")).toBe(`/s/Token/assets/${id}?d=${id}`);
  expect(image.getAttribute("srcset")).toContain(`/s/Token/assets/${id}?d=${id}&w=320 320w`);
});

it("follows the width the author gave the image", async () => {
  const half = await render(<MarkdownRenderer markdown={`![Photo](${src})<!-- kh-image width=50% align=left -->`} imageSizes={sizes} />);
  expect(half.getAttribute("sizes")).toBe("auto, (min-width: 860px) 406px, calc(50vw - 24px)");
  expect(half.style.width).toBe("100%");
  // A linked image is its own box: `fit-content` would measure the loaded size instead of the image.
  const linked = await render(<ImageSources sizes={sizes}><LinkedImageScope><MarkdownImage src={src} layout={{ width: null, align: "center" }} /></LinkedImageScope></ImageSources>);
  expect(linked.style.width).toBe("");
  expect([linked.style.display, linked.style.marginLeft, linked.getAttribute("width")]).toEqual(["block", "auto", "2560"]);
  const unknown = await render(<LinkedImageScope><MarkdownImage src={src} layout={{ width: null, align: "center" }} /></LinkedImageScope>);
  expect(unknown.style.width).toBe("fit-content");
});

it("asks for the share of a row that each of its pictures has, and keeps that out of the page", async () => {
  const layout = "<!-- kh-image width=25% align=left -->";
  for (const [pictures, share] of [[2, "400px"], [3, "263px"]] as const) {
    // The second is linked. Its author's width waits, as the first one's does.
    const markdown = [`![A](${src})${layout}`, `[![B](${src})${layout}](/elsewhere)`, `![C](${src})`].slice(0, pictures).join("") + "<!-- kh-image-row -->";
    await render(<MarkdownRenderer markdown={markdown} imageSizes={sizes} />);
    const images = [...container.querySelectorAll("img")];
    expect(images.map(image => image.getAttribute("sizes")!.split(", ")[1])).toEqual(Array(pictures).fill(`(min-width: 860px) ${share}`));
    expect(container.innerHTML).not.toContain("data-kh-row=");
  }
});

it("hands the browser's own image menu the original", async () => {
  const image = await render(<ImageSources sizes={sizes}><MarkdownImage src={src} alt="Photo" /></ImageSources>);
  await act(async () => image.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  expect([image.hasAttribute("srcset"), image.hasAttribute("sizes")]).toEqual([false, false]);
  // Its box stays: only what fills it changes.
  expect([image.getAttribute("src"), image.getAttribute("width"), image.getAttribute("height")]).toEqual([src, "2560", "1440"]);
});

it("enlarges the original, whatever size the page loaded", async () => {
  await render(<ImageSources sizes={sizes}><MarkdownImage src={src} alt="Photo" /></ImageSources>);
  await act(async () => container.querySelector("button")!.click());
  const enlarged = document.querySelector<HTMLImageElement>('[role="dialog"] img')!;
  expect([enlarged.getAttribute("src"), enlarged.hasAttribute("srcset")]).toEqual([src, false]);
  expect(document.querySelector('[role="dialog"] a')?.getAttribute("href")).toBe(src);
});
