import { createRequire } from "node:module";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

/**
 * One page is several server components, and each asks for what it needs: the reads they have in
 * common must reach the services once. React's own `cache` decides that, by the arguments of each
 * call, so this runs the real one (`react`'s server build) with a render's store behind it. An
 * omitted argument and `undefined` are different to it, which is easy to write and shows nowhere
 * but in the number of statements.
 */
const mocks = vi.hoisted(() => ({ services: vi.fn() }));
vi.mock("@/server/composition", () => ({ applicationServices: mocks.services }));
vi.mock("react", async (original) => {
  const server = createRequire(import.meta.url)(path.resolve("node_modules/react/cjs/react.react-server.production.js"));
  const store = new Map<() => unknown, unknown>();
  server.__SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.A = {
    getCacheForType: (create: () => unknown) => {
      if (!store.has(create)) store.set(create, create());
      return store.get(create);
    },
  };
  return { ...(await original<typeof import("react")>()), cache: server.cache };
});

import SourceLayout from "@/app/w/[workspaceId]/knowledge/[sourceId]/layout";
import { getKnowledgeExplorerModel, getWorkspaceKnowledgeSources, getWorkspaceShellModel } from "@/server/knowledge-read";

const source = { id: "s", workspaceId: "w", name: "Notes" };
const calls: Record<string, number> = {};
const once = <T>(name: string, value: T) => async () => { calls[name] = (calls[name] ?? 0) + 1; return value; };
beforeEach(() => {
  // The composition root shares the caller itself within a render.
  const established = { caller: { identity: { id: "u", name: "U", emp_id: "E" } } };
  mocks.services.mockReturnValue({
    establishTrustedCaller: async () => established,
    workspaceAccess: { navigation: once("navigation", { items: [{ id: "w" }] }), workspaceState: once("workspace", {}) },
    queries: { getSource: once("source", source), listSources: once("sources", [source]), listTree: once("tree", []) },
  });
});

it("reads what the workspace, the source and the document have in common once for a document page", async () => {
  await Promise.all([
    getWorkspaceShellModel("w"),
    getWorkspaceKnowledgeSources("w"),
    SourceLayout({ params: Promise.resolve({ workspaceId: "w", sourceId: "s" }), children: "page" }),
    getWorkspaceShellModel("w"),
    getKnowledgeExplorerModel("w", "s", { includeArchived: true, pathToDocumentId: "d" }),
  ]);
  expect(calls).toEqual({ navigation: 1, workspace: 1, sources: 1, source: 1, tree: 1 });
});
