// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DOCUMENT_FLUSH_EVENT, type DocumentFlushRequest } from "@/components/knowledge/document-flush";
import type { UserMenu as UserMenuComponent } from "@/components/shell/user-menu";

const spies = vi.hoisted(() => ({ signOut: vi.fn<typeof fetch>(async () => new Response(null, { status: 204 })), clear: vi.fn(), toast: vi.fn() }));
vi.mock("@/components/knowledge/diagram-cache", () => ({ clearDiagramCache: spies.clear }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => spies.toast }));

let host: HTMLDivElement;
let root: Root;
let page: HTMLElement;
// Afresh for each test: a sign-out that went through leaves its page for good, so it never ends there.
let UserMenu: typeof UserMenuComponent;
let listener: ((event: Event) => void) | undefined;
beforeEach(async () => {
  vi.resetModules();
  ({ UserMenu } = await import("@/components/shell/user-menu"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const spy of Object.values(spies)) spy.mockClear();
  vi.stubGlobal("fetch", spies.signOut);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  page = document.body.appendChild(document.createElement("main"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  page.remove();
  vi.useRealTimers();
  if (listener) window.removeEventListener(DOCUMENT_FLUSH_EVENT, listener);
  listener = undefined;
  vi.unstubAllGlobals();
});

const NOT_SAVED = { message: "Your latest changes to this page could not be saved, so you were not signed out. Save or discard them, then try again.", tone: "danger" };
const rows = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
async function open(canSignOut: boolean) {
  await act(async () => root.render(<UserMenu identityId="user" identityName="Wang" identityEmpId="DEMO-1" workspaceId="ws" canSignOut={canSignOut} />));
  await openMenu();
}
async function openMenu() {
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  await vi.waitFor(() => expect(rows().length).toBeGreaterThan(0));
}
const signOut = () => act(async () => rows().find((row) => row.textContent === "Sign out")!.click());
/** An open page, whatever document it is, answering the request with `save`. */
function openPage(save: () => Promise<unknown>) {
  listener = (event) => {
    const request = (event as CustomEvent<DocumentFlushRequest>).detail;
    expect(request.documentId).toBeUndefined();
    request.wait(save());
  };
  window.addEventListener(DOCUMENT_FLUSH_EVENT, listener);
}

it("offers Sign out only where the Hub holds the session", async () => {
  await open(false);
  expect(rows().map((row) => row.textContent)).not.toContain("Sign out");
  expect(rows().map((row) => row.textContent)).not.toContain("Delete account…");
});

it("offers account deletion next to Sign out for a Google session", async () => {
  await open(true);
  expect(rows().map(row => row.textContent).slice(-2)).toEqual(["Delete account…", "Sign out"]);
});

it("saves the open page, clears the drawings kept in this browser, then signs out", async () => {
  let saved!: () => void;
  openPage(() => new Promise<void>((resolve) => { saved = resolve; }));
  await open(true);
  expect(rows().at(-1)!.textContent).toBe("Sign out");
  await signOut();
  expect(spies.signOut).not.toHaveBeenCalled();
  expect(page.inert).toBe(true);
  // Choosing it again while it waits changes nothing: the page still takes no input.
  await openMenu();
  await signOut();
  expect(page.inert).toBe(true);
  // The drawer that holds the menu may close meanwhile.
  await act(async () => root.render(null));
  await act(async () => saved());
  await vi.waitFor(() => expect(spies.clear).toHaveBeenCalledOnce());
  expect(spies.signOut).toHaveBeenCalledExactlyOnceWith("/api/sign-out", expect.objectContaining({ method: "POST" }));
  // It is on its way to the sign-in page: nothing typed now could be saved.
  expect(page.inert).toBe(true);
});

it("stays signed in and says why when the open page cannot be saved", async () => {
  openPage(() => Promise.reject(new Error("offline")));
  await open(true);
  await signOut();
  await vi.waitFor(() => expect(spies.toast).toHaveBeenCalledWith(NOT_SAVED));
  expect(spies.signOut).not.toHaveBeenCalled();
  expect(spies.clear).not.toHaveBeenCalled();
  expect(page.inert).toBe(false);
});

it("stays signed in while a draft is not in the account yet", async () => {
  const unsaved = (event: Event) => event.preventDefault();
  window.addEventListener("beforeunload", unsaved);
  try {
    await open(true);
    await signOut();
    await vi.waitFor(() => expect(spies.toast).toHaveBeenCalledWith(NOT_SAVED));
    expect(spies.signOut).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("beforeunload", unsaved);
  }
});

it.each([
  ["refused", async () => new Response(null, { status: 500 })],
  ["never answered", async () => { throw new TypeError("offline"); }],
])("says so and gives the page back when signing out is %s", async (_case, answer) => {
  spies.signOut.mockImplementationOnce(answer);
  await open(true);
  await signOut();
  await vi.waitFor(() => expect(spies.toast).toHaveBeenCalledWith({ message: "You could not be signed out. Check your connection, then try again.", tone: "danger" }));
  expect(page.inert).toBe(false);
  expect(spies.clear).not.toHaveBeenCalled();
});

it("gives the page back when a save never ends, does not sign out later unasked, and can be tried again", async () => {
  let saved!: () => void;
  openPage(() => new Promise<void>((resolve) => { saved = resolve; }));
  await open(true);
  vi.useFakeTimers();
  await signOut();
  expect(page.inert).toBe(true);
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(page.inert).toBe(false);
  expect(spies.toast).toHaveBeenLastCalledWith({ message: "You could not be signed out. Check your connection, then try again.", tone: "danger" });
  await act(async () => { saved(); await vi.advanceTimersByTimeAsync(0); });
  expect(spies.signOut).not.toHaveBeenCalled();
  vi.useRealTimers();
  await openMenu();
  await signOut();
  await act(async () => saved());
  await vi.waitFor(() => expect(spies.clear).toHaveBeenCalledOnce());
});
