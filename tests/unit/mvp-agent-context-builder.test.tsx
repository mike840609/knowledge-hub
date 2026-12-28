// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AgentContextBuilder } from "@/components/knowledge/agent-context-builder";
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { workspace: { id: "ws", lifecycleState: "ACTIVE" }, actions: { canImport: true, canWrite: true } } }),
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());
it("prepares the selected saved content, offers manual clipboard fallback and invalidates changed selections", async () => {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => { if (!url.endsWith("/agent-context") || init?.method !== "POST") throw new Error("Unexpected request"); return Response.json({ markdown: "# Saved context\nbody", bytes: 20, documentCount: 1, threadCount: 2, commentCount: 3, linkCount: 4 }); }); vi.stubGlobal("fetch", fetch);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const click = async (name: string) => { const button = [...host.querySelectorAll("button")].find(b => b.textContent === name)!; await act(async () => { button.click(); }); };
  try {
    await act(async () => root.render(<AgentContextBuilder workspaceId="ws" documents={[{ documentId: "doc", sourceId: "s", title: "Guide", sourceName: "Wiki", sourcePath: "docs/guide.md" }]} />));
    const checkbox = host.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    const primary = () => [...host.querySelectorAll("button")].filter(button => button.className.includes("bg-kh-primary")).map(button => button.textContent);
    await act(async () => checkbox.click()); expect(primary()).toEqual(["Prepare context"]); await click("Prepare context"); expect(primary()).toEqual(["Copy for Agent"]);
    expect(JSON.parse(fetch.mock.calls[0]?.[1]?.body as string)).toEqual({ documentIds: ["doc"] });
    const preview = host.querySelector<HTMLTextAreaElement>("textarea")!; expect(preview.value).toContain("Saved context");
    expect(host.textContent).toContain("1 documents · 2 discussions · 3 comments · 4 links");
    let copied = "";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied = text; } } });
    await click("Copy for Agent"); expect(copied).toBe(preview.value);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    await click("Copy for Agent"); expect(host.querySelector('[role="alert"]')?.textContent).toContain("copy it manually"); expect(document.activeElement).toBe(preview); expect(preview.selectionEnd).toBe(preview.value.length);
    await act(async () => checkbox.click()); expect(host.querySelector("textarea")).toBeNull(); expect(primary()).toEqual(["Prepare context"]);
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it("preselects the neighbourhood and says how much of it", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const documents = ["a", "b", "c"].map(id => ({ documentId: id, sourceId: "s", title: id.toUpperCase(), sourceName: "Wiki", sourcePath: null }));
  try {
    await act(async () => root.render(<AgentContextBuilder workspaceId="ws" documents={documents} initialDocumentIds={["a", "b"]} nearby={{ selected: 2, total: 5 }} />));
    expect([...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map(box => box.checked)).toEqual([true, true, false]);
    expect(host.textContent).toContain("Started with 2 of 5 nearby documents.");
    await act(async () => root.render(<AgentContextBuilder workspaceId="ws" documents={documents} initialDocumentIds={["a", "b"]} nearby={{ selected: 2, total: 2 }} />));
    expect(host.textContent).toContain("Started with 2 nearby documents.");
    await act(async () => root.render(<AgentContextBuilder key="alone" workspaceId="ws" documents={documents} initialDocumentIds={["a"]} nearby={{ selected: 1, total: 1 }} />));
    expect(host.textContent).not.toContain("nearby document");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
