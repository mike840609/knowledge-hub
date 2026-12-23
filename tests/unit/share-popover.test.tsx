// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestShare } from "@/components/actions/action-menu";
import { ShareLinkDialogHost } from "@/components/knowledge/share-link-dialog-host";
import { ToastProvider } from "@/components/ui/toast";

const navigation = vi.hoisted(() => ({ pathname: "/w/ws/knowledge/s/d1" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({ requestWorkspaceAccessCheck: vi.fn(), useWorkspaceAuthorization: vi.fn() }));

let root: Root;
let host: HTMLDivElement;
let answers: { links: unknown[]; viaFolders?: unknown[] };
const app = () => <ToastProvider>
  <button type="button" onClick={(event) => requestShare({ documentId: "d1" }, event.currentTarget)}>Share</button>
  <button type="button" onClick={() => requestShare({ documentId: "d1" })}>From a menu</button>
  <p>Page</p>
  <input aria-label="Note" />
  <ShareLinkDialogHost />
</ToastProvider>;
const settle = () => act(async () => { await vi.dynamicImportSettled(); await new Promise((done) => setTimeout(done, 20)); });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  navigation.pathname = "/w/ws/knowledge/s/d1";
  answers = { links: [] };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(answers)));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(app()));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const button = (text: string) => [...document.querySelectorAll("button")].find((found) => found.textContent === text)!;
const popup = () => document.querySelector<HTMLElement>('[role="dialog"][data-open]');
const press = async (target: Element) => {
  await act(async () => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    (target as HTMLElement).click();
  });
  await settle();
};

/** The next request waits for the answer given to the function returned. */
const hold = () => {
  let answer!: (response: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => { answer = resolve; }));
  return (response: Response) => answer(response);
};

describe("sharing from a button", () => {
  it("opens beside the button, leaves the page undimmed and shows the button as open", async () => {
    await press(button("Share"));
    expect(popup()?.textContent).toContain("Current access");
    expect(document.querySelector(".bg-kh-overlay")).toBeNull();
    expect(button("Share").getAttribute("aria-expanded")).toBe("true");
    expect(button("Share").hasAttribute("data-popup-open")).toBe(true);
  });

  it("closes when the button is pressed again, and gives the button back its look", async () => {
    await press(button("Share"));
    await press(button("Share"));
    expect(popup()).toBeNull();
    expect(button("Share").getAttribute("aria-expanded")).toBe("false");
    expect(button("Share").hasAttribute("data-popup-open")).toBe(false);
  });

  it("closes on a press outside it, and when the page changes", async () => {
    await press(button("Share"));
    await press(document.querySelector("p")!);
    expect(popup()).toBeNull();
    await press(button("Share"));
    expect(popup()).not.toBeNull();
    navigation.pathname = "/w/ws/knowledge/s/d2";
    await act(async () => root.render(app()));
    await settle();
    expect(popup()).toBeNull();
  });

  it("gives focus back to the button, unless the reader has put it elsewhere", async () => {
    const leave = () => act(async () => { await new Promise((done) => setTimeout(done, 200)); });
    button("Share").focus();
    await press(button("Share"));
    await press(document.querySelector('[role="dialog"] [aria-label="Close"]')!);
    await leave();
    expect(document.activeElement).toBe(button("Share"));
    await press(button("Share"));
    const note = document.querySelector<HTMLInputElement>('input[aria-label="Note"]')!;
    await act(async () => { note.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); note.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); note.focus(); note.click(); });
    await leave();
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(note);
  });

  it("stays open under its button until a request is answered", async () => {
    await press(button("Share"));
    const answer = hold();
    await press(button("Create link"));
    await press(button("Share"));
    expect(popup()).not.toBeNull();
    await act(async () => answer(Response.json({ error: { code: "X", message: "Could not create it." } }, { status: 500 })));
    await settle();
    expect(popup()?.textContent).toContain("Could not create it.");
    await press(button("Share"));
    expect(popup()).toBeNull();
  });

  it("a request that fails after the page has changed still says so", async () => {
    await press(button("Share"));
    const answer = hold();
    await press(button("Create link"));
    navigation.pathname = "/w/ws/knowledge/s/d2";
    await act(async () => root.render(app()));
    await settle();
    expect(popup()).toBeNull();
    await act(async () => answer(Response.json({ error: { code: "X", message: "Could not create it." } }, { status: 500 })));
    await settle();
    expect(document.body.textContent).toContain("Could not create it.");
  });

  it("stays in place when it moves on to a shared folder's links", async () => {
    answers = { links: [], viaFolders: [{ folderNodeId: "n1", name: "Handbook" }] };
    await press(button("Share"));
    answers = { links: [] };
    await press(button("Handbook"));
    expect(popup()?.textContent).toContain("Share folder Handbook");
    expect(document.querySelector(".bg-kh-overlay")).toBeNull();
  });
});

it("a request with no button opens the centred dialog", async () => {
  await press(button("From a menu"));
  expect(popup()?.textContent).toContain("Current access");
  expect(document.querySelector(".bg-kh-overlay")).not.toBeNull();
});
