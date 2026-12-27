// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { actions: { canWrite: true } } }),
  requestWorkspaceAccessCheck: () => {},
}));

const offer = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/components/knowledge/title-link-update", () => ({ offerTitleLinks: offer }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import { RevisionRestore } from "@/components/knowledge/revision-restore";

const old = { id: "r1", revisionNo: 1, title: "Plan", markdown: "v1" };
let root: Root;
let host: HTMLElement;
const fetched = vi.fn();
const show = (current: typeof old) => act(async () => root.render(<RevisionRestore documentId="d1" href="/d/d1" historical={old} current={current} editable />));
const button = () => host.querySelector("button")!;
const refusal = (code: string, message: string) => new Response(JSON.stringify({ error: { code, message } }), { status: 409 });
const sent = () => fetched.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).expectedCurrentRevisionId);

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetched.mockReset());
  router.push.mockReset(); router.refresh.mockReset(); offer.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await show({ ...old, id: "r2", revisionNo: 2, markdown: "v2" });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("refreshes on a conflict, asks for another look, and restores over the version it then shows", async () => {
  fetched.mockResolvedValueOnce(refusal("REVISION_CONFLICT", "The document changed while this revision was being prepared.")).mockResolvedValueOnce(Response.json({}));
  await act(async () => button().click());
  expect(router.refresh).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("This document has changed since you opened this page. The comparison now shows its current version. Review it, then restore again.");
  // Nothing is restored over a version the reader has not seen.
  expect(fetched).toHaveBeenCalledTimes(1);
  await show({ ...old, id: "r3", revisionNo: 3, markdown: "v3" });
  expect(button().disabled).toBe(false);
  await act(async () => button().click());
  expect(sent()).toEqual(["r2", "r3"]);
  expect(router.push).toHaveBeenCalledWith("/d/d1");
});

it("keeps the server's words for any other refusal, and does not refresh", async () => {
  fetched.mockResolvedValueOnce(refusal("DOCUMENT_LOCKED", "This page is locked."));
  await act(async () => button().click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("This page is locked.");
  expect(router.refresh).not.toHaveBeenCalled();
});

it("offers to update the links when the restored version has another title, which is a rename", async () => {
  fetched.mockResolvedValueOnce(Response.json({}));
  await show({ ...old, id: "r2", revisionNo: 2, title: "Newer plan" });
  await act(async () => button().click());
  expect(offer).toHaveBeenCalledWith(toast, "d1", "Newer plan");
});

it("offers nothing when the title stays, or nothing was restored", async () => {
  fetched.mockResolvedValueOnce(Response.json({}));
  await act(async () => button().click());
  await act(async () => root.render(null));
  fetched.mockResolvedValueOnce(refusal("DOCUMENT_LOCKED", "This page is locked."));
  await show({ ...old, id: "r2", revisionNo: 2, title: "Newer plan" });
  await act(async () => button().click());
  expect(offer).not.toHaveBeenCalled();
});
