// @vitest-environment jsdom
import { act, createElement, useLayoutEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { focusArrival } from "@/components/knowledge/arrival-focus";
import { NewNoteStarter } from "@/components/knowledge/new-note-starter";
import { takeTyped } from "@/components/knowledge/typing-ahead";
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from "@/components/ui/menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  takeTyped();
  vi.unstubAllGlobals();
});

/** A row's menu, whose popup goes in the commit that brings `page`. */
async function closeMenuInto(page: ReactNode) {
  const menu = (popup: boolean) => createElement(MenuRoot, { key: "menu", open: popup, modal: false },
    createElement(MenuTrigger, { "aria-label": "Actions" } as never),
    popup ? createElement(MenuContent, null, createElement(MenuItem, null, "New document here")) : null);
  await act(async () => { root.render([menu(true)]); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  expect(document.querySelector('[role="menu"]')!.contains(document.activeElement)).toBe(true);
  await act(async () => { root.render([menu(false), createElement("div", { key: "page" }, page)]); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
}

function Field({ arrive }: { arrive: (place: () => void) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { arrive(() => field.current!.focus()); }, [arrive]);
  return createElement("textarea", { ref: field, "aria-label": "Title" });
}
const focused = () => document.activeElement?.getAttribute("aria-label");

it("a menu closing in the same commit takes a plain focus back to its button", async () => {
  await closeMenuInto(createElement(Field, { arrive: (place) => place() }));
  expect(focused()).toBe("Actions");
});

it("the arriving field keeps the focus", async () => {
  await closeMenuInto(createElement(Field, { arrive: focusArrival }));
  expect(focused()).toBe("Title");
});

it("so does a new note's starting page", async () => {
  await closeMenuInto(createElement(NewNoteStarter, { workspaceId: "ws-1", userId: "user-1", folderId: null, seedTitle: null, composeHref: "/x?compose=" }));
  expect(focused()).toBe("Title");
});

it("places once when nothing takes the focus, and never after the field is gone", async () => {
  const field = host.appendChild(document.createElement("textarea"));
  const place = vi.fn(() => field.focus());
  focusArrival(place);
  await Promise.resolve();
  expect(place).toHaveBeenCalledOnce();
  focusArrival(place);
  field.remove();
  await Promise.resolve();
  expect(place).toHaveBeenCalledTimes(2);
});
