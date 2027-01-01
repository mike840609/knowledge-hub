// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageLibraryDialog } from "@/components/knowledge/image-library-dialog";
import { useImageUpload } from "@/components/knowledge/use-image-upload";
import type { MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { ToastProvider } from "@/components/ui/toast";
import type { InsertImages } from "@/lib/note-images";
import { toWorkspaceErrorResponse } from "@/server/http-error-response";
import { DomainError } from "@/shared/domain/errors";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const workspaceId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const documentId = "0192f3a4-5b6c-7d8e-9f01-23456789abce";
const base = `/api/workspaces/${workspaceId}/images`;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
const alert = () => document.querySelector('[role="alert"]')?.textContent ?? "";

describe("the place for images that are already uploaded", () => {
  const images = [{ url: "/api/assets/0199f000-0000-7000-8000-000000000011", alt: "Photo" }];
  let hook: ReturnType<typeof useImageUpload>;
  const changed = vi.fn();
  function Note({ source, editor = null, text }: { source: boolean; editor?: MarkdownEditor | null; text?: string }) {
    const textarea = useRef<HTMLTextAreaElement>(null);
    hook = useImageUpload({ workspaceId, documentId, enabled: true, source, editor: { current: editor }, textarea, onSourceChange: changed });
    return <>{text !== undefined && <textarea ref={textarea} defaultValue={text} />}{hook.button}{hook.feedback}</>;
  }
  const show = async (props: Parameters<typeof Note>[0]) => {
    await act(async () => root.render(<ToastProvider><Note {...props} /></ToastProvider>));
    // The Markdown field waits for the parser.
    await vi.waitFor(async () => { await settle(); expect(container.querySelector<HTMLButtonElement>('[aria-label="Insert image"]')!.disabled).toBe(false); });
  };
  const take = async () => { let insert: InsertImages | null = null; await act(async () => { insert = hook.prepareInsertion(); }); return insert as InsertImages | null; };

  it("is the caret of the Markdown field, which takes the focus and then the images", async () => {
    await show({ source: true, text: "Before after" });
    const field = container.querySelector("textarea")!;
    field.setSelectionRange(7, 7);
    const insert = await take();
    expect(document.activeElement).toBe(field);
    await act(async () => { expect(insert!(images)).toBe(true); });
    expect(field.value).toBe(`Before ![Photo](${images[0].url})after`);
    expect(changed).toHaveBeenCalledWith(field.value);
    // Used once.
    await act(async () => { expect(insert!(images)).toBe(false); });
    expect(alert()).toContain("The insertion point changed");
  });

  it("is let go without images, and says why where there is none", async () => {
    await show({ source: true, text: "```\ncode\n```" });
    const field = container.querySelector("textarea")!;
    field.setSelectionRange(6, 6);
    expect(await take()).toBeNull();
    expect(alert()).toContain("Place the cursor in a paragraph");
    field.value = "Text";
    field.setSelectionRange(4, 4);
    const insert = await take();
    expect(alert()).toBe("");
    await act(async () => { expect(insert!([])).toBe(false); });
    expect([field.value, alert()]).toEqual(["Text", ""]);
  });

  it("is the rendered editor's own", async () => {
    const insert = vi.fn(() => true);
    const prepareImageInsertion = vi.fn<() => InsertImages | null>(() => insert);
    await show({ source: false, editor: { prepareImageInsertion } as unknown as MarkdownEditor });
    (await take())!(images);
    expect(insert).toHaveBeenCalledExactlyOnceWith(images);
    prepareImageInsertion.mockReturnValue(null);
    expect(await take()).toBeNull();
    expect(alert()).toContain("Place the cursor in a paragraph");
  });
});

describe("the library", () => {
  const id = (n: number) => `0199f000-0000-7000-8000-${String(n).padStart(12, "0")}`;
  const image = (n: number, description = `Image ${n}`) => ({ id: id(n), description, width: 1200, height: 600, uploadedAt: "2026-12-30T10:00:00.000Z" });
  const insert = vi.fn<InsertImages>(() => true);
  const close = vi.fn();
  let pages: Record<string, unknown>;
  let reused: { status: number; body: unknown };
  const requests: { url: string; body?: unknown }[] = [];
  beforeEach(() => {
    insert.mockReset().mockReturnValue(true);
    close.mockReset();
    requests.length = 0;
    pages = { "": { images: [image(1, "Release flow"), image(2), image(3)], next: null } };
    reused = { status: 200, body: {} };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const page = pages[new URL(url, "https://hub.test").searchParams.get("after") ?? ""];
      if (init?.method !== "POST") return page ? Response.json(page) : Response.json({ error: { code: "INTERNAL_ERROR" } }, { status: 500 });
      const { assetIds } = JSON.parse(String(init.body)) as { assetIds: string[] };
      return Response.json(reused.status === 200 ? { urls: assetIds.map(asset => `/api/assets/${asset}`) } : reused.body, { status: reused.status });
    }));
  });
  const open = async () => {
    await act(async () => root.render(<ImageLibraryDialog open onClose={close} workspaceId={workspaceId} target={`?documentId=${documentId}`} insert={insert} returnTo={null} />));
    await settle();
  };
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type=checkbox]')];
  const button = (name: string | RegExp) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(({ textContent }) => typeof name === "string" ? textContent === name : name.test(textContent ?? ""))!;
  const press = (element: HTMLElement) => act(async () => { element.focus(); element.click(); });
  const key = (name: string) => act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));

  it("shows thumbnails that are no use of an image, named by what they show", async () => {
    await open();
    expect(requests).toEqual([{ url: base }]);
    const [first] = document.querySelectorAll<HTMLImageElement>('[role="dialog"] img');
    expect([first.getAttribute("src"), first.alt, first.getAttribute("loading")]).toEqual([`${base}/${id(1)}`, "", "lazy"]);
    expect(boxes().map(box => box.labels![0].textContent)).toEqual([expect.stringContaining("Release flow"), expect.stringContaining("Image 2"), expect.stringContaining("Image 3")]);
    expect(button("Insert image").disabled).toBe(true);
  });

  it("inserts the chosen images in the order they were chosen, under their own descriptions", async () => {
    await open();
    for (const n of [2, 0, 1, 1]) await press(boxes()[n]);
    expect(boxes().map(box => box.labels![0].textContent!.match(/Number \d/)?.[0])).toEqual(["Number 2", undefined, "Number 1"]);
    await press(button("Insert 2 images"));
    await settle();
    expect(requests.at(-1)).toEqual({ url: `${base}/reuse?documentId=${documentId}`, body: { assetIds: [id(3), id(1)] } });
    expect(insert).toHaveBeenCalledExactlyOnceWith([{ url: `/api/assets/${id(3)}`, alt: "Image 3" }, { url: `/api/assets/${id(1)}`, alt: "Release flow" }]);
    expect(close).toHaveBeenCalledOnce();
  });

  it("is one tab stop that the arrow keys move through", async () => {
    await open();
    boxes().forEach((box, index) => Object.defineProperty(box.closest("li"), "offsetTop", { value: index < 2 ? 0 : 100 }));
    expect(document.activeElement).toBe(boxes()[0]);
    expect(boxes().map(box => box.tabIndex)).toEqual([0, -1, -1]);
    for (const [name, at] of [["ArrowRight", 1], ["ArrowRight", 2], ["ArrowRight", 2], ["ArrowUp", 0], ["ArrowUp", 0], ["ArrowDown", 2], ["ArrowDown", 2], ["ArrowLeft", 1], ["Home", 0], ["End", 2]] as const) {
      await key(name);
      expect(boxes().indexOf(document.activeElement as HTMLInputElement), name).toBe(at);
    }
    expect(boxes().map(box => box.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("loads further pages and goes on at the first new image", async () => {
    pages[""] = { images: [image(1), image(2)], next: "9~x" };
    pages["9~x"] = { images: [image(2), image(4)], next: null };
    await open();
    await press(boxes()[1]);
    await press(button("Load more"));
    await settle();
    expect(requests.at(-1)?.url).toBe(`${base}?after=9~x`);
    // An image uploaded meanwhile moves the pages along. It is not listed twice.
    expect(boxes()).toHaveLength(3);
    expect(document.activeElement).toBe(boxes()[2]);
    expect(boxes()[1].checked).toBe(true);
    expect(button("Load more")).toBeUndefined();
  });

  it("says when there is nothing to show, and lets a failed list be asked for again", async () => {
    delete pages[""];
    await open();
    expect(alert()).toContain("Could not load your images");
    pages[""] = { images: [], next: null };
    await press(button("Try again"));
    await settle();
    expect(alert()).toBe("");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("No images yet");
  });

  it("keeps the choice when inserting fails, and lists again when an image has gone", async () => {
    await open();
    await press(boxes()[1]);
    reused = { status: 500, body: {} };
    await press(button("Insert image"));
    await settle();
    expect(alert()).toContain("Please try again");
    expect([insert.mock.calls.length, close.mock.calls.length, boxes()[1].checked]).toEqual([0, 0, true]);
    reused = toWorkspaceErrorResponse(new DomainError("ASSET_NOT_FOUND", "Image unavailable."));
    pages[""] = { images: [image(1, "Release flow")], next: null };
    await press(button("Insert image"));
    await settle();
    expect(alert()).toContain("no longer available");
    expect(boxes().map(box => box.checked)).toEqual([false]);
    expect(insert).not.toHaveBeenCalled();
  });

  it("closes without a word to the server when cancelled, and lets the place go", async () => {
    await open();
    await press(button("Cancel"));
    expect(close).toHaveBeenCalledOnce();
    expect(insert).toHaveBeenCalledExactlyOnceWith([]);
    expect(requests).toHaveLength(1);
  });
});
