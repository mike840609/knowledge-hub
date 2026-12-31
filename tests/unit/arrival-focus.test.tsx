// @vitest-environment jsdom
import { act, createElement, useLayoutEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { focusArrival } from "@/components/knowledge/arrival-focus";
import { NewNoteStarter } from "@/components/knowledge/new-note-starter";
import { bufferTyping, takeTyped } from "@/components/knowledge/typing-ahead";
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from "@/components/ui/menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => vi.fn() }));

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
    popup ? createElement(MenuContent, null, createElement(MenuItem, null, "Create document here")) : null);
  await act(async () => { root.render([menu(true)]); });
  await act(async () => {
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')?.contains(document.activeElement)).toBe(true));
  });
  await act(async () => { root.render([menu(false), createElement("div", { key: "page" }, page)]); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
}

function Field({ arrive }: { arrive: (place: () => void) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { arrive(() => field.current!.focus()); }, [arrive]);
  return createElement("textarea", { ref: field, "aria-label": "Title" });
}
const focused = () => document.activeElement?.getAttribute("aria-label");

it("recovers focus when a closing menu returns it to the trigger in a microtask", async () => {
  const trigger = host.appendChild(document.createElement("button"));
  const field = host.appendChild(document.createElement("textarea"));
  queueMicrotask(() => trigger.focus());
  focusArrival(() => field.focus());
  await Promise.resolve();
  expect(document.activeElement).toBe(field);
});

it("the arriving field keeps the focus", async () => {
  await closeMenuInto(createElement(Field, { arrive: focusArrival }));
  expect(focused()).toBe("Title");
});

it("so does a new note's starting page", async () => {
  await closeMenuInto(createElement(NewNoteStarter, { workspaceId: "ws-1", userId: "user-1", folderId: null, seedTitle: null, composeHref: "/x?compose=" }));
  expect(focused()).toBe("Title");
});

it("keeps the starter's caret after a body typed early", async () => {
  bufferTyping({ text: "Plan", body: "First words", entered: true });
  await closeMenuInto(createElement(NewNoteStarter, { workspaceId: "ws-1", userId: "user-1", folderId: null, seedTitle: null, composeHref: "/x?compose=" }));
  const body = document.activeElement as HTMLTextAreaElement;
  expect([focused(), body.value, body.selectionStart, body.selectionEnd]).toEqual(["Content", "First words", 11, 11]);
});

it("does not try again when the field took no focus", async () => {
  const field = host.appendChild(document.createElement("textarea"));
  field.disabled = true;
  const place = vi.fn(() => field.focus());
  focusArrival(place);
  host.appendChild(document.createElement("button")).focus();
  await Promise.resolve();
  expect(place).toHaveBeenCalledOnce();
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
