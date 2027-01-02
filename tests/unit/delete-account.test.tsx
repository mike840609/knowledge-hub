// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeleteAccount } from "@/components/shell/delete-account";

const finish = vi.hoisted(() => vi.fn());
vi.mock("@/components/shell/deleted-session", () => ({ finishAccountDeletion: finish }));

const request = vi.fn<typeof fetch>();
const identityId = "019378ad-2110-7000-8999-111111111111";
const workspaceId = "019378ad-2110-7000-8999-222222222222";
const removed = { sourceIds: ["019378ad-2110-7000-8999-333333333333"], snapshotIds: [] };
let host: HTMLDivElement;
let root: Root;
let change: (open: boolean) => void;
const focus = createRef<HTMLButtonElement>();
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  change = open => root.render(<DeleteAccount {...{ identityId, workspaceId, identityName: "Robin", open, onOpenChange: change, returnFocus: focus }} />);
  await act(async () => change(true));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  request.mockReset();
  finish.mockReset();
  vi.unstubAllGlobals();
});

const input = () => document.querySelector<HTMLInputElement>("input")!;
const buttons = () => document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button");
const danger = () => buttons()[1];

async function type(text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("explains permanence and retention, focuses Cancel and requires a fresh exact phrase every time", async () => {
  const copy = document.querySelector("[role=alertdialog]")!.textContent!;
  for (const phrase of ["Robin", "My Space", "Google", "backups", "Team", "devices", "DELETE"]) expect(copy).toContain(phrase);
  expect(buttons()[0].textContent).toBe("Cancel");
  await vi.waitFor(() => expect(document.activeElement).toBe(buttons()[0]));
  expect(input().labels?.[0].textContent).toContain("DELETE");
  for (const word of ["", "delete", " DELETE", "DELETE "]) {
    await type(word);
    expect(danger().disabled).toBe(true);
  }
  await type("DELETE");
  expect(danger().disabled).toBe(false);
  await act(async () => buttons()[0].click());
  await act(async () => change(true));
  expect(input().value).toBe("");
  expect(danger().disabled).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

it("binds one request to the displayed account and waits for the commit before ending the session", async () => {
  let resolve!: (answer: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
  await type("DELETE");
  await act(async () => danger().click());
  expect(request).toHaveBeenCalledExactlyOnceWith("/api/account", expect.objectContaining({
    method: "DELETE",
    headers: { "Content-Type": "application/json", "If-Match": '"' + identityId + '"' },
    body: JSON.stringify({ confirmation: "DELETE" }),
  }));
  expect(danger().disabled).toBe(true);
  expect(input().disabled).toBe(true);
  await act(async () => buttons()[0].click());
  expect(input().disabled).toBe(true);
  expect(finish).not.toHaveBeenCalled();
  await act(async () => resolve(Response.json(removed)));
  expect(finish).toHaveBeenCalledExactlyOnceWith(identityId, workspaceId, removed);
});

it.each([
  [409, "IDENTITY_STATE_CHANGED", /account changed/i],
  [409, "LAST_TEAM_OWNER", /owner/i],
  [409, "ACCOUNT_REQUIRES_OPERATOR", /operator/i],
  [401, "AUTH_REQUIRED", /sign in/i],
  [500, "INTERNAL_ERROR", /confirm/i],
  [200, "INVALID_REPLY", /confirm/i],
] as const)("stays open after %s %s without exposing server details or retrying", async (status, code, message) => {
  request.mockResolvedValueOnce(Response.json({ error: { code, message: "driver detail" } }, { status }));
  await type("DELETE");
  await act(async () => danger().click());
  const alert = document.querySelector("[role=alert]")!;
  expect(alert.textContent).toMatch(message);
  expect(alert.textContent).not.toContain("driver detail");
  expect(input().value).toBe("");
  expect(danger().disabled).toBe(true);
  expect(request).toHaveBeenCalledOnce();
  expect(finish).not.toHaveBeenCalled();
});
