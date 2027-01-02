// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageStorageView } from "@/components/personal/image-storage-view";
import { UnusedImages } from "@/components/personal/unused-images";
import { ToastProvider } from "@/components/ui/toast";
import { browserImageIds } from "@/lib/browser-image-ids";
import { formatSize, imageCount } from "@/lib/image-figures";
import { ImageCheckTimeoutError } from "@/modules/sources/domain/image-use";
import { toWorkspaceErrorResponse } from "@/server/http-error-response";
import { DomainError } from "@/shared/domain/errors";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/profile/images" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const workspaceId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const base = `/api/workspaces/${workspaceId}/images/unused`;
const failed = (error: Error) => { const { status, body } = toWorkspaceErrorResponse(error); return Response.json(body, { status }); };
const id = (n: number) => `0199f000-0000-7000-8000-${String(n).padStart(12, "0")}`;

it("writes a size in the unit that suits it", () => {
  expect([0, 1, 1024, 9_999, 1_048_000, 1_048_576, 44_354_765, 1_073_700_000, 5_368_709_120].map(formatSize))
    .toEqual(["0 KB", "1 KB", "1 KB", "10 KB", "1023 KB", "1.0 MB", "42.3 MB", "1.0 GB", "5.0 GB"]);
  expect([0, 1, 2].map(imageCount)).toEqual(["0 images", "1 image", "2 images"]);
});

describe("the ids this browser mentions", () => {
  afterEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });

  it("are all that stand in what it keeps, whatever it is and however it is written", () => {
    localStorage.setItem("kh:draft", JSON.stringify({ markdown: `![a](/api/assets/${id(1)}) ![b](https://hub.test/api/assets/${id(2).toUpperCase()}?w=320)` }));
    localStorage.setItem("anything", `x${id(1)}x`);
    sessionStorage.setItem("kh:comment", id(3));
    sessionStorage.setItem(id(4), "the name of a key is no content");
    expect(browserImageIds().sort()).toEqual([id(1), id(2), id(3)]);
  });

  it("are none where the browser keeps nothing, and are not given when it cannot be read to the end", () => {
    sessionStorage.setItem("kh:comment", id(3));
    const local = vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    expect(browserImageIds()).toEqual([id(3)]);
    local.mockRestore();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Broken"); });
    expect(browserImageIds).toThrow("Broken");
  });
});

describe("the numbers", () => {
  const document = (n: number, title: string, archived = false) => ({ documentId: id(n), sourceId: id(90), title, archived, images: n, bytes: n * 1024 * 1024 });
  const usage = { images: 128, bytes: 44_354_765, copyBytes: 13_736_346, unused: { images: 3, bytes: 3_355_443 }, documents: [document(2, "Release flow"), document(1, "Old plan", true)] };
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("say what is counted, and link each document", () => {
    const html = renderToStaticMarkup(<ToastProvider><ImageStorageView workspaceId={workspaceId} usage={usage} /></ToastProvider>);
    const said = text(html);
    for (const part of ["128", "42.3 MB", "including 13.1 MB of smaller copies", "up to 3.2 MB", "current version", "2 images · 2.0 MB", "1 image · 1.0 MB", "Find unused images"]) expect(said).toContain(part);
    expect(said).toMatch(/Old plan.*Archived/);
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, href]) => href);
    expect(links).toEqual([`/w/${workspaceId}/profile`, `/w/${workspaceId}/knowledge/${id(90)}/${id(2)}`, `/w/${workspaceId}/knowledge/${id(90)}/${id(1)}?includeArchived=true`]);
  });

  it("leave out what there is none of", () => {
    const nothing = text(renderToStaticMarkup(<ToastProvider><ImageStorageView workspaceId={workspaceId} usage={{ images: 0, bytes: 0, copyBytes: 0, unused: { images: 0, bytes: 0 }, documents: [] }} /></ToastProvider>));
    expect(nothing).toContain("No images yet");
    expect(nothing).not.toMatch(/Find unused|Could be freed|current version/);
    const used = text(renderToStaticMarkup(<ToastProvider><ImageStorageView workspaceId={workspaceId} usage={{ ...usage, copyBytes: 0, unused: { images: 0, bytes: 0 }, documents: [] }} /></ToastProvider>));
    expect(used).not.toMatch(/Find unused|smaller copies|up to/);
    expect(used).toContain("None of your images has gone unused for a month");
    expect(used).toContain("No document shows an image you uploaded");
  });
});

describe("the clean-up", () => {
  const image = (n: number, bytes = 1024 * 1024) => ({ id: id(n), width: 1200, height: 800, uploadedAt: "2026-10-30T10:00:00.000Z", bytes });
  let root: Root;
  let container: HTMLDivElement;
  let found: { status?: number; body: unknown };
  let removed: (ids: string[]) => Response | Promise<Response>;
  const requests: { url: string; body: { keep: string[]; assetIds?: string[] } }[] = [];
  beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    requests.length = 0;
    router.refresh.mockReset();
    found = { body: { images: [image(1), image(2), image(3, 2048)], kept: 0, more: false } };
    removed = ids => Response.json({ deleted: ids, bytes: ids.length * 1024 * 1024 });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      requests.push({ url, body });
      return url.endsWith("/delete") ? removed(body.assetIds) : Response.json(found.body, { status: found.status ?? 200 });
    }));
    await act(async () => root.render(<ToastProvider><UnusedImages workspaceId={workspaceId} /></ToastProvider>));
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const button = (name: string | RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter(({ textContent }) => typeof name === "string" ? textContent === name : name.test(textContent ?? "")).at(-1)!;
  const press = async (element: HTMLElement) => { await act(async () => { element.focus(); element.click(); }); await settle(); };
  const boxes = () => [...container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  const alert = () => document.querySelector('[role="alert"]')?.textContent ?? "";
  const status = () => document.querySelector('[role="status"]')?.textContent ?? "";

  it("looks for nothing by itself, and sends what this browser's drafts mention", async () => {
    await settle();
    expect(requests).toEqual([]);
    localStorage.setItem("kh:draft", `![a](/api/assets/${id(7)})`);
    await press(button("Find unused images"));
    expect(requests).toEqual([{ url: base, body: { keep: [id(7)] } }]);
    expect(container.textContent).toContain("3 images, 2.0 MB");
    expect(boxes().map(box => box.labels![0].textContent)).toEqual([expect.stringMatching(/1200 × 800.*1.0 MB/), expect.stringMatching(/1.0 MB/), expect.stringMatching(/2 KB/)]);
  });

  it("deletes what was chosen and confirmed, and nothing else", async () => {
    await press(button("Find unused images"));
    expect(boxes().some(({ checked }) => checked)).toBe(false);
    expect(button(/^Delete/).disabled).toBe(true);
    await press(boxes()[2]);
    await press(boxes()[0]);
    await press(button("Delete 2 images"));
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toMatch(/Delete 2 images\?.*1.0 MB.*cannot be undone/);
    await press(button("Cancel"));
    expect(requests).toHaveLength(1);

    localStorage.setItem("kh:draft", id(8));
    await press(button("Delete 2 images"));
    await press(button("Delete 2 images"));
    expect(requests.at(-1)).toEqual({ url: `${base}/delete`, body: { assetIds: [id(1), id(3)], keep: [id(8)] } });
    expect(boxes()).toHaveLength(1);
    expect(status()).toContain("Deleted 2 images");
    expect(container.textContent).toContain("1 image, 1.0 MB");
    expect(router.refresh).toHaveBeenCalledOnce();
    // The button that had the focus has nothing left to delete.
    expect(document.activeElement?.textContent).toContain("1 image, 1.0 MB");
  });

  it("chooses all or none at once", async () => {
    await press(button("Find unused images"));
    await press(button("Select all"));
    expect(boxes().every(({ checked }) => checked)).toBe(true);
    expect(button("Delete 3 images")).toBeTruthy();
    await press(boxes()[1]);
    await press(button("Select all"));
    await press(button("Select none"));
    expect(boxes().some(({ checked }) => checked)).toBe(false);
  });

  it("says when an image stayed because something uses it again", async () => {
    await press(button("Find unused images"));
    await press(button("Select all"));
    removed = () => Response.json({ deleted: [id(1)], bytes: 1024 * 1024 });
    await press(button("Delete 3 images"));
    await press(button("Delete 3 images"));
    expect(status()).toMatch(/Deleted 1 image, 1.0 MB freed. 2 images stayed: in use again/);
    // None is left, so the button to look again is where to go on.
    expect(boxes()).toHaveLength(0);
    expect(document.activeElement).toBe(button("Search again"));
  });

  it("deletes many in parts, and says how far it came when one fails", async () => {
    found.body = { images: Array.from({ length: 150 }, (_, n) => image(n + 1)), kept: 0, more: true };
    await press(button("Find unused images"));
    expect(container.textContent).toContain("150 images, 150.0 MB");
    expect(container.textContent).toMatch(/unused the longest/);
    await press(button("Select all"));
    removed = ids => ids.length === 100 ? Response.json({ deleted: ids, bytes: ids.length * 1024 * 1024 }) : failed(new ImageCheckTimeoutError());
    await press(button("Delete 150 images"));
    await press(button("Delete 150 images"));
    expect(requests.slice(1).map(({ body }) => body.assetIds!.length)).toEqual([100, 50]);
    expect(alert()).toMatch(/Deleted 100 images.*The others are still there/);
    expect(boxes()).toHaveLength(50);
    expect(boxes().every(({ checked }) => checked)).toBe(true);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("says that nothing was deleted when the check fails", async () => {
    await press(button("Find unused images"));
    await press(boxes()[0]);
    for (const [answer, message] of [
      [() => failed(new ImageCheckTimeoutError()), /took too long.*Nothing was deleted/],
      [() => failed(new Error("Unexpected")), /Something went wrong.*Nothing was deleted/],
      [() => failed(new DomainError("WORKSPACE_ARCHIVED", "Archived")), /You cannot delete images here now.*Nothing was deleted/],
    ] as const) {
      removed = answer;
      await press(button("Delete 1 image"));
      await press(button("Delete 1 image"));
      expect(alert()).toMatch(message);
      expect(boxes()).toHaveLength(3);
    }
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("does not claim to know what a lost connection did", async () => {
    await press(button("Find unused images"));
    await press(boxes()[0]);
    for (const lost of [() => { throw new TypeError("Failed to fetch"); }, () => new Response("<html>Gateway timeout</html>", { status: 504 })]) {
      removed = lost;
      await press(button("Delete 1 image"));
      await press(button("Delete 1 image"));
      expect(alert()).toMatch(/not known whether these images were deleted. Search again/);
      expect(alert()).not.toContain("Nothing was deleted");
      expect(boxes()).toHaveLength(0);
      expect(document.activeElement).toBe(button("Search again"));
      await press(button("Search again"));
      await press(boxes()[0]);
    }
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it("explains an empty answer, a kept image and a failed search", async () => {
    found.body = { images: [], kept: 0, more: false };
    await press(button("Find unused images"));
    expect(container.textContent).toContain("No unused images");
    found.body = { images: [], kept: 2, more: false };
    await press(button("Search again"));
    expect(container.textContent).toContain("still mentions them: 2 images");
    found = { status: 503, body: { error: { code: "IMAGE_CHECK_TIMEOUT" } } };
    await press(button("Search again"));
    expect(alert()).toMatch(/took too long/);
    expect(boxes()).toHaveLength(0);
  });
});
