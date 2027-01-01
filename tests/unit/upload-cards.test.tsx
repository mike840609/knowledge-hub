// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UploadCards } from "@/components/knowledge/image-upload/upload-cards";
import { UploadFailure } from "@/components/knowledge/image-upload/upload-queue";
import type { ImagePlace } from "@/lib/note-images";
import { bench, settle } from "../fixtures/upload-bench";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:made"), revokeObjectURL: vi.fn() });
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

/** A page with a text whose cards stand in it, and the region above it. */
async function open({ canRetry = true, inText = true } = {}) {
  const uploads = bench();
  const text = document.body.appendChild(document.createElement("article"));
  const page = document.body.appendChild(document.createElement("div"));
  const keys = vi.fn();
  page.addEventListener("keydown", keys);
  const onRetry = vi.fn();
  const field = document.body.appendChild(document.createElement("textarea"));
  const onLeave = vi.fn(() => field.focus());
  root = createRoot(page);
  const draw = (allowed = canRetry) => act(async () => root.render(createElement(UploadCards, { queue: uploads.queue, canRetry: allowed, onRetry, onLeave })));
  await draw();
  const slot = (name: string): ImagePlace => {
    const element = document.createElement("span");
    return { ...uploads.place(name), element: text.appendChild(element), release: () => element.remove() };
  };
  const step = (run: () => unknown) => act(async () => { await run(); await settle(); });
  return {
    ...uploads, text, page, keys, onRetry, onLeave, draw, step, field,
    choose: (...names: string[]) => step(() => uploads.add(names, names.map(name => inText ? slot(name) : uploads.place(name)))),
    card: (name: string) => document.querySelector<HTMLElement>(`[role="group"][aria-label="${name}"]`),
    buttons: () => Array.from(document.querySelectorAll("button"), button => button.getAttribute("aria-label") ?? button.textContent),
    press: (name: string, focus = false) => step(() => {
      const button = Array.from(document.querySelectorAll("button")).find(button => (button.getAttribute("aria-label") ?? button.textContent) === name)!;
      if (focus) button.focus();
      button.click();
    }),
    said: () => page.querySelector('[aria-live="polite"]')!.textContent,
    alerts: () => Array.from(document.querySelectorAll('[role="alert"]'), alert => alert.textContent),
  };
}
type Opened = Awaited<ReturnType<typeof open>>;
const failFirst = ({ step, sending }: Opened, failure = new UploadFailure("No connection.", true)) => step(() => sending[0].fail(failure));

describe("a card", () => {
  it("says at its place what is happening, and goes with its picture", async () => {
    const page = await open();
    const { card, choose, prepared, preparing, sending, sent, step, text } = page;
    await choose("a.jpg");
    const bar = () => card("a.jpg")!.querySelector("progress")!;
    expect(text.contains(card("a.jpg"))).toBe(true);
    expect([card("a.jpg")!.textContent, bar().getAttribute("aria-label"), bar().hasAttribute("value")]).toEqual(["a.jpgPreparing…Cancel", "Upload of a.jpg", false]);
    await step(() => preparing[0].thumbnail(new Blob(["small"])));
    expect(card("a.jpg")!.innerHTML).toContain("blob:made");
    await step(() => prepared("a.jpg"));
    await step(() => sending[0].progress(0.456));
    expect([card("a.jpg")!.textContent, bar().value, bar().max]).toEqual(["a.jpgUploading 45%Cancel", 45, 100]);
    await step(() => sending[0].progress(1));
    expect([card("a.jpg")!.textContent, bar().hasAttribute("value")]).toEqual(["a.jpgProcessing…Cancel", false]);
    await step(() => sent("a.jpg"));
    expect(card("a.jpg")).toBeNull();
  });

  it("is not drawn while the file is still being read", async () => {
    const page = await open();
    page.work.check = () => new Promise(() => {});
    await page.choose("a.jpg");
    expect([page.card("a.jpg"), page.said()]).toEqual([null, ""]);
  });

  it("gives the reason of a failure once, with the file it belongs to, and the way on", async () => {
    const page = await open();
    await page.choose("a.jpg", "b.jpg");
    await page.step(() => page.prepared("a.jpg"));
    await failFirst(page);
    expect(page.alerts()).toEqual(["a.jpg: No connection."]);
    expect(page.card("a.jpg")!.querySelector("progress")).toBeNull();
    expect(page.buttons()).toEqual(["Retry a.jpg", "Remove a.jpg", "Cancel upload"]);
    await page.press("Retry a.jpg");
    expect(page.onRetry).toHaveBeenCalledWith(page.id("a.jpg"));
    await page.press("Remove a.jpg");
    expect(page.card("a.jpg")).toBeNull();
  });

  it("offers no Retry that cannot work", async () => {
    const page = await open();
    await page.choose("a.jpg", "b.jpg");
    await page.step(() => page.prepared("a.jpg"));
    await failFirst(page, new UploadFailure("This page is locked.", false));
    expect(page.buttons()).toEqual(["Remove a.jpg", "Cancel upload"]);
    await page.step(() => page.prepared("b.jpg"));
    await page.step(() => page.sending[1].fail(new UploadFailure("No connection.", true)));
    await page.draw(false);
    const retry = document.querySelector<HTMLButtonElement>('[aria-label="Retry b.jpg"]')!;
    expect(retry.disabled).toBe(true);
  });

  it("leads to the sign-in page when that is what stands in the way", async () => {
    const page = await open();
    await page.choose("a.jpg");
    await page.step(() => page.prepared("a.jpg"));
    await failFirst(page, new UploadFailure("Signed out.", true, "AUTH_REQUIRED"));
    const link = page.card("a.jpg")!.querySelector("a")!;
    expect([link.getAttribute("href"), link.target]).toEqual(["/login", "_blank"]);
  });
});

describe("several cards", () => {
  it("are cancelled one by one or together, and the failed ones stay", async () => {
    const page = await open();
    await page.choose("a.jpg", "b.jpg", "c.jpg", "d.jpg");
    expect(page.buttons()).toEqual(["Cancel a.jpg", "Cancel b.jpg", "Cancel c.jpg", "Cancel d.jpg", "Cancel uploads"]);
    await page.press("Cancel d.jpg");
    expect(page.buttons()).toEqual(["Cancel a.jpg", "Cancel b.jpg", "Cancel c.jpg", "Cancel uploads"]);
    await page.step(() => page.prepared("a.jpg"));
    await failFirst(page);
    expect(page.buttons()).toEqual(["Retry a.jpg", "Remove a.jpg", "Cancel b.jpg", "Cancel c.jpg", "Cancel uploads"]);
    await page.press("Cancel uploads");
    expect(page.buttons()).toEqual(["Retry a.jpg", "Remove a.jpg"]);
  });

  it("stand in a list above a text that can hold none", async () => {
    const page = await open({ inText: false });
    await page.choose("a.jpg", "b.jpg");
    const list = page.page.querySelector('ul[aria-label="Image uploads"]')!;
    expect(Array.from(list.children, item => item.querySelector('[role="group"]')!.getAttribute("aria-label"))).toEqual(["a.jpg", "b.jpg"]);
    expect(page.buttons()).toContain("Cancel uploads");
    await page.press("Cancel uploads");
    expect(page.page.querySelector("ul")).toBeNull();
  });
});

describe("what a screen reader hears", () => {
  it("is one sentence when pictures start and one when the last is done, and never a percentage", async () => {
    const page = await open();
    const heard: string[] = [];
    new MutationObserver(() => { if (page.said() !== heard.at(-1)) heard.push(page.said()!); })
      .observe(page.page.querySelector('[aria-live="polite"]')!, { childList: true, characterData: true, subtree: true });
    await page.choose("a.jpg", "b.jpg");
    for (const name of ["a.jpg", "b.jpg"]) {
      await page.step(() => page.prepared(name));
      await page.step(() => page.sending.at(-1)!.progress(0.5));
      await page.step(() => page.sent(name));
    }
    expect(heard).toEqual(["Uploading 2 images.", "2 images added."]);
    await page.choose("c.jpg");
    await page.press("Cancel upload");
    expect(heard.slice(2)).toEqual(["Uploading 1 image.", ""]);
  });
});

describe("the keyboard", () => {
  it("goes back to the text from a button that has done its work, and a pointer never leaves the text", async () => {
    const page = await open();
    await page.choose("a.jpg", "b.jpg");
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    page.card("a.jpg")!.querySelector("button")!.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await page.press("Cancel a.jpg");
    expect(page.onLeave).not.toHaveBeenCalled();
    await page.step(() => page.prepared("b.jpg"));
    await page.step(() => page.sending[0].fail(new UploadFailure("No connection.", true)));
    await page.press("Retry b.jpg", true);
    expect(document.activeElement).toBe(page.field);
  });

  it("goes back with Escape, which nothing behind the card hears", async () => {
    const page = await open({ inText: false });
    await page.choose("a.jpg");
    const button = page.card("a.jpg")!.querySelector("button")!;
    button.focus();
    const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    await page.step(() => button.dispatchEvent(key));
    expect([key.defaultPrevented, document.activeElement === page.field]).toEqual([true, true]);
  });

  it("goes back when the card in the list it was on is done", async () => {
    const page = await open({ inText: false });
    await page.choose("a.jpg");
    page.card("a.jpg")!.querySelector("button")!.focus();
    await page.step(() => page.prepared("a.jpg"));
    await page.step(() => page.sent("a.jpg"));
    expect(document.activeElement).toBe(page.field);
  });
});
