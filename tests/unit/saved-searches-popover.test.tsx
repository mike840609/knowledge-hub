// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SavedSearches } from "@/components/search/saved-searches";
import { ToastProvider } from "@/components/ui/toast";

vi.mock("next/navigation", () => ({ usePathname: () => "/w/ws/search", useSearchParams: () => new URLSearchParams("q=now"), useRouter: () => ({ replace: vi.fn() }) }));

const filters = { q: "x", scope: "workspace", source: "", path: "", from: "", to: "", offset: "0", sort: "relevance", archived: false };
let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async () => Response.json({ version: 1, searches: [{ id: "weekly", name: "Weekly", filters }] }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<ToastProvider><SavedSearches workspaceId="ws" /></ToastProvider>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const button = (name: string) => [...document.querySelectorAll("button")]
  .find((found) => (found.getAttribute("aria-label") ?? found.textContent) === name);
const name = () => document.querySelector<HTMLInputElement>('input[aria-label="Saved search name"]')!;
const toggle = () => act(async () => button("Saved searches")!.click());

// Catches a rename abandoned by closing the popover: the next name typed would have renamed that search.
it("forgets a rename when the popover closes", async () => {
  await toggle();
  await act(async () => button("Rename Weekly")!.click());
  expect(name().value).toBe("Weekly");
  await toggle();
  await toggle();
  expect(name().value).toBe("");
  expect(button("Save current search")).toBeDefined();
});

it("selects the existing name for replacement and returns focus on cancel", async () => {
  await toggle();
  const rename = button("Rename Weekly")!;
  await act(async () => rename.click());
  expect(document.activeElement).toBe(name());
  expect([name().selectionStart, name().selectionEnd]).toEqual([0, "Weekly".length]);
  await act(async () => button("Cancel")!.click());
  expect(document.activeElement).toBe(rename);
  expect(name().value).toBe("");
});

it("offers a retry in the same popover after a failed load", async () => {
  const load = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ version: 2, searches: [] }));
  vi.stubGlobal("fetch", load);
  await act(async () => root.render(<ToastProvider><SavedSearches workspaceId="another" /></ToastProvider>));
  await toggle();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Unable to load saved searches");
  await act(async () => button("Retry")!.click());
  expect(load).toHaveBeenCalledTimes(2);
  expect(button("Save current search")).toBeDefined();
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

it("leaves rename mode when a conflict reload finds that search gone", async () => {
  await toggle();
  await act(async () => button("Rename Weekly")!.click());
  const changed = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ version: 2, searches: [] }));
  vi.stubGlobal("fetch", changed);
  await act(async () => button("Rename search")!.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("deleted in another session");
  expect(name().value).toBe("");
  expect(button("Rename search")).toBeUndefined();
  expect(button("Save current search")).toBeDefined();
});

it("restores a deleted search only against the version returned by the delete", async () => {
  await toggle();
  const weekly = { id: "weekly", name: "Weekly", filters };
  const put = vi.fn()
    .mockResolvedValueOnce(Response.json({ version: 7, searches: [] }))
    .mockResolvedValueOnce(Response.json({ version: 8, searches: [weekly] }));
  vi.stubGlobal("fetch", put);
  await act(async () => button("Delete Weekly")!.click());
  expect(button("Rename Weekly")).toBeUndefined();
  await act(async () => button("Undo")!.click());
  expect(put.mock.calls[1][1].method).toBe("PUT");
  expect(JSON.parse(put.mock.calls[1][1].body)).toEqual({ version: 7, searches: [weekly] });
  // Undo lives outside the popover, so clicking it dismisses the list.
  await toggle();
  expect(button("Rename Weekly")).toBeDefined();
});

it("uses arrows to scan names and keeps a place in the list after deleting one", async () => {
  const saved = ["First", "Next", "Last"].map((label, index) => ({ id: String(index), name: label, filters }));
  const fetches = vi.fn()
    .mockResolvedValueOnce(Response.json({ version: 1, searches: saved }))
    .mockResolvedValueOnce(Response.json({ version: 2, searches: [saved[0], saved[2]] }));
  vi.stubGlobal("fetch", fetches);
  await toggle();
  const links = document.querySelectorAll<HTMLAnchorElement>('[role=dialog] li a');
  links[0].focus();
  const press = (key: string) => act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  await press("End");
  expect(document.activeElement).toBe(links[2]);
  await press("ArrowUp");
  expect(document.activeElement).toBe(links[1]);
  await act(async () => button("Delete Next")!.click());
  expect(document.activeElement).toBe(links[2]);
  await press("Home");
  expect(document.activeElement).toBe(links[0]);
});
