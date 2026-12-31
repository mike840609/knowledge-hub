import { expect, it, vi } from "vitest";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { DomainError } from "@/modules/knowledge/domain/errors";
import { rowsById } from "../fixtures/rows-by-id";

const caller = { identity: { id: "user" }, identitySynced: true, validatedExternalGroupIds: [] } as never;
const documents: Record<string, { id: string; sourceId: string; status: "ACTIVE" | "ARCHIVED" }> = {
  mine: { id: "mine", sourceId: "srcA", status: "ACTIVE" },
  archived: { id: "archived", sourceId: "srcA", status: "ARCHIVED" },
  foreign: { id: "foreign", sourceId: "srcB", status: "ACTIVE" },
};
const policies: Record<string, { id: string; workspaceId: string; status: "ACTIVE" }> = {
  srcA: { id: "srcA", workspaceId: "wsA", status: "ACTIVE" },
  srcB: { id: "srcB", workspaceId: "wsB", status: "ACTIVE" },
};

function service(overrides: { findDocument?: (id: string) => never; membershipFails?: Error } = {}) {
  const revisions = { findCurrent: vi.fn() };
  const repositories = {
    users: { upsertIdentity: vi.fn() },
    documents: rowsById(overrides.findDocument ?? ((id: string) => documents[id])),
    sourcePolicy: rowsById((id: string) => policies[id]),
    workspaceAccess: {
      requireMembership: vi.fn(async (_caller: unknown, workspaceId: string) => {
        if (overrides.membershipFails) throw overrides.membershipFails;
        if (workspaceId !== "wsA") throw new DomainError("WORKSPACE_NOT_FOUND", "Not a member.");
      }),
    },
    revisions,
  };
  const uow = {
    run: vi.fn(async (work: (r: unknown) => unknown) => work(repositories)),
    read: vi.fn(async (work: (r: unknown) => unknown) => work(repositories)),
  };
  return { queries: new KnowledgeQueryServiceImpl(uow as never), uow, revisions, repositories };
}

it("locates readable documents in one read without reading a revision", async () => {
  const { queries, uow, revisions } = service();
  const found = await queries.locateDocuments(caller, ["mine", "archived"], { includeArchived: true });
  expect([...found]).toEqual([
    ["mine", { sourceId: "srcA", workspaceId: "wsA" }],
    ["archived", { sourceId: "srcA", workspaceId: "wsA" }],
  ]);
  expect(uow.read).toHaveBeenCalledTimes(1);
  expect(uow.run).not.toHaveBeenCalled();
  expect(revisions.findCurrent).not.toHaveBeenCalled();
});

it("leaves out documents the caller cannot read: missing, another workspace's, or archived unless asked", async () => {
  const { queries } = service();
  const found = await queries.locateDocuments(caller, ["mine", "missing", "foreign", "archived"]);
  expect([...found.keys()]).toEqual(["mine"]);
});

it("reads the documents, their Sources and the caller's access to each Workspace once for the whole list", async () => {
  const { queries, repositories } = service();
  await queries.locateDocuments(caller, ["mine", "archived", "mine", "foreign", "missing"], { includeArchived: true });
  expect(repositories.documents.findByIds.mock.calls).toEqual([[["mine", "archived", "foreign", "missing"]]]);
  expect(repositories.sourcePolicy.findByIds.mock.calls).toEqual([[["srcA", "srcB"]]]);
  expect(repositories.workspaceAccess.requireMembership.mock.calls.map(([, workspaceId]) => workspaceId)).toEqual(["wsA", "wsB"]);
  expect(repositories.documents.findById).not.toHaveBeenCalled();
  expect(repositories.sourcePolicy.findById).not.toHaveBeenCalled();
});

it("answers nothing for an empty list, without a connection", async () => {
  const { queries, uow } = service();
  await expect(queries.locateDocuments(caller, [])).resolves.toEqual(new Map());
  expect(uow.read).not.toHaveBeenCalled();
});

it("fails instead of hiding a database failure as an unreadable document", async () => {
  const { queries } = service({ findDocument: () => { throw new Error("connection lost"); } });
  await expect(queries.locateDocuments(caller, ["mine"])).rejects.toThrow("connection lost");
});

it("fails instead of hiding a failed access check as an unreadable document", async () => {
  const { queries } = service({ membershipFails: new Error("connection lost") });
  await expect(queries.locateDocuments(caller, ["mine"])).rejects.toThrow("connection lost");
});
