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
