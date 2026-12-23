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
