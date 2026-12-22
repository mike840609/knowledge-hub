// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ImportMarkdown, canImportInto } from "@/components/knowledge/import-markdown";
import { GovernanceRequestError } from "@/components/workspaces/governance-error";
import { MAX_MARKDOWN_BYTES } from "@/lib/markdown-limits";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Import = (file: { filename: string; markdown: string }) => Promise<void>;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (onImport: Import) => act(() => root.render(createElement(ImportMarkdown, { onImport })));
const button = () => host.querySelector("button")!;
const alert = () => host.querySelector('[role="alert"]')?.textContent;

/** jsdom's File has no arrayBuffer(), and its input takes no files from a script. */
async function choose(name: string, bytes: Uint8Array) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = { name, size: bytes.byteLength, arrayBuffer: async () => bytes.slice().buffer };
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}
const text = (value: string) => new TextEncoder().encode(value);

it.each([["", "", true], ["Untitled", "", true], [" ", "", true], ["Plan", "", false], ["Untitled", "x", false]])(
  "title %j with content %j can take a file: %s", (title, markdown, shown) => {
    expect(canImportInto({ title, markdown })).toBe(shown);
  });

it("offers Markdown files and passes the chosen one's name and text on", async () => {
  const onImport = vi.fn<Import>(async () => {});
  show(onImport);
  expect(button().textContent).toBe("Import Markdown file");
  expect(host.textContent).toContain(".md, .markdown");
  expect(host.querySelector("input")!.accept).toBe(".md,.markdown");
  await choose("a.md", text("# 標題"));
  expect(onImport).toHaveBeenCalledExactlyOnceWith({ filename: "a.md", markdown: "# 標題" });
});

it("says a file is not UTF-8 and does not import it", async () => {
  const onImport = vi.fn<Import>(async () => {});
  show(onImport);
  await choose("a.md", new Uint8Array([0xff, 0xfe, 0xfa]));
  expect(alert()).toBe("This file is not valid UTF-8 text and cannot be imported.");
  expect(onImport).not.toHaveBeenCalled();
});

it("says a file is over the limit and does not import it", async () => {
  const onImport = vi.fn<Import>(async () => {});
  show(onImport);
  await choose("a.md", new Uint8Array(4 * 1024 * 1024).fill(97));
  expect(alert()).toBe("This file is too large (4.0 MB). The limit is 3.5 MB.");
  expect(onImport).not.toHaveBeenCalled();
});

it("leaves a recovery file's limit to the server, since its marker and properties are not the text", async () => {
  const onImport = vi.fn<Import>(async () => {});
  show(onImport);
  await choose("a.kh-recovery.md", new Uint8Array(MAX_MARKDOWN_BYTES + 100).fill(97));
  expect(onImport).toHaveBeenCalledOnce();
});

it("shows why an import failed, and takes the same file again", async () => {
  const onImport = vi.fn<Import>(async () => {});
  onImport.mockRejectedValueOnce(new GovernanceRequestError({ code: "DOCUMENT_LOCKED", message: "This page is locked." }));
  show(onImport);
  await choose("a.md", text("x"));
  expect(alert()).toBe("This page is locked.");
  expect(button().disabled).toBe(false);
  expect(host.querySelector("input")!.value).toBe("");
  await choose("a.md", text("x"));
  expect(onImport).toHaveBeenCalledTimes(2);
  expect(alert()).toBeUndefined();
});

it("says it is importing, and keeps the focused button in place without taking a second press", async () => {
  let finish = () => {};
  const onImport = vi.fn<Import>(() => new Promise<void>(resolve => { finish = resolve; }));
  show(onImport);
  const live = host.querySelector('[aria-live="polite"]')!;
  const picker = vi.spyOn(host.querySelector("input")!, "click");
  expect(live.textContent).toBe("");
  button().focus();
  await choose("a.md", text("x"));
  expect(button().textContent).toBe("Importing…");
  expect(live.textContent).toBe("Importing…");
  // Natively disabled, it would drop the focus to the page.
  expect(button().disabled).toBe(false);
  expect(button().getAttribute("aria-disabled")).toBe("true");
  act(() => button().click());
  expect(picker).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(live.textContent).toBe("");
  expect(document.activeElement).toBe(button());
  act(() => button().click());
  expect(picker).toHaveBeenCalledOnce();
});
