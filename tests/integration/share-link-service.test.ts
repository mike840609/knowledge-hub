import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { KnowledgeSearchService } from "@/modules/knowledge/application/knowledge-search-service";
import type { KnowledgeRepositories, KnowledgeUnitOfWork } from "@/modules/knowledge/ports/unit-of-work";
import { ApplyFolderImportService } from "@/modules/sources/application/apply-folder-import";
import { CreateFolderImportService } from "@/modules/sources/application/create-folder-import";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { FinalizeFolderImportService } from "@/modules/sources/application/finalize-folder-import";
import { UploadFolderImportEntriesService } from "@/modules/sources/application/upload-folder-import-entries";
import { DEFAULT_IMPORT_LIMITS } from "@/modules/sources/domain/import-limits";
import { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createDocumentFixture, createDocumentForAnySource, createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

function newIdentity(name: string): UserIdentity {
  const id = uuidv7();
  return { id, emp_id: `SHARE-${id}`, name, org_code: "SHARE" };
}

function service(unitOfWork: KnowledgeUnitOfWork = new MariaDbUnitOfWork(pool), clock?: () => Date) {
  return new DocumentShareService(unitOfWork, new RandomShareTokenIssuer(), clock);
}

/** A My Space owned by a fresh user, with one HUB_MANAGED document in it. */
async function mySpaceDocument() {
  const owner = newIdentity("Share Owner");
  const unitOfWork = new MariaDbUnitOfWork(pool);
  await unitOfWork.run((repositories) => repositories.users.upsertIdentity(owner));
  const { workspace } = await new PersonalWorkspaceService(unitOfWork).ensurePersonalWorkspace(owner.id);
  const caller = callerFromIdentity(owner);
  const sourceId = await ensureDefaultHubSource(unitOfWork, caller, workspace.id);
  const created = await new HubKnowledgeCommandServiceImpl(unitOfWork).createDocument(caller, {
    sourceId, parentId: null, title: "Shared Runbook", markdown: "first body", metadata: {},
  });
  return { owner, caller, workspaceId: workspace.id, sourceId, documentId: created.documentId, revisionId: created.revisionId };
}

/** A repository whose one method is replaced; keeps the prototype's other methods. */
function replacing<T extends object>(repository: T, method: keyof T, implementation: unknown): T {
  return new Proxy(repository, {
    get: (target, property, receiver) => (property === method ? implementation : Reflect.get(target, property, receiver)),
  });
}

/** Wraps the real unit of work, replacing some repositories. */
function overriding(override: (repositories: KnowledgeRepositories) => Partial<KnowledgeRepositories>): KnowledgeUnitOfWork & { runs: number } {
  const inner = new MariaDbUnitOfWork(pool);
  const wrapper = {
    runs: 0,
    run<T>(work: (repositories: KnowledgeRepositories) => Promise<T>): Promise<T> {
      wrapper.runs += 1;
      return inner.run((repositories) => work({ ...repositories, ...override(repositories) }));
    },
    read<T>(work: (repositories: KnowledgeRepositories) => Promise<T>): Promise<T> {
      return inner.read((repositories) => work({ ...repositories, ...override(repositories) }));
    },
  };
  return wrapper;
}

async function count(sql: string, params: unknown[]): Promise<number> {
  const rows = await pool.query<{ n: unknown }[]>(sql, params);
  return Number(rows[0].n);
}

const linkRows = (documentId: string) => count("SELECT COUNT(*) AS n FROM document_share_links WHERE document_id = ?", [documentId]);
const auditRows = (workspaceId: string, eventType: string) =>
  count("SELECT COUNT(*) AS n FROM workspace_audit_events WHERE workspace_id = ? AND event_type = ?", [workspaceId, eventType]);
const tokenOf = (path: string) => path.slice("/s/".length);

describe("DocumentShareService.create (share-link spec §5.1, §7.3, §8)", () => {
  it("issues a UUIDv4 link that expires in 30 days by default", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const now = new Date("2026-09-23T08:00:00.000Z");
    const link = await service(undefined, () => now).create(caller, { documentId });
    expect(link.path).toMatch(/^\/s\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(link.expiresAt?.toISOString()).toBe("2026-10-23T08:00:00.000Z");
    expect(link.active).toBe(true);
  });

  it("never issues a token computable from a neighbouring ID", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const shares = service();
    const first = await shares.create(caller, { documentId });
    const second = await shares.create(caller, { documentId });
    const asNumber = (uuid: string) => BigInt(`0x${uuid.replaceAll("-", "")}`);
    const difference = asNumber(tokenOf(second.path)) - asNumber(tokenOf(first.path));
    expect(difference === 1n || difference === -1n).toBe(false);
    for (const link of [first, second]) {
      expect(tokenOf(link.path)).not.toBe(link.id);
      expect(tokenOf(link.path)).not.toBe(documentId);
    }
  });

  it("appends one audit event whose payload does not carry the token", async () => {
    const { caller, documentId, workspaceId } = await mySpaceDocument();
    const link = await service().create(caller, { documentId, label: "backend team", expiresInDays: 7 });
    expect(await auditRows(workspaceId, "DOCUMENT_SHARE_LINK_CREATED")).toBe(1);
    const rows = await pool.query<{ payload: unknown }[]>(
      "SELECT payload FROM workspace_audit_events WHERE workspace_id = ? AND event_type = 'DOCUMENT_SHARE_LINK_CREATED'", [workspaceId]);
    expect(JSON.stringify(rows[0].payload)).not.toContain(tokenOf(link.path));
  });

  it("rolls the link back when its audit event cannot be written", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const failing = overriding((repositories) => ({
      auditEvents: replacing(repositories.auditEvents, "append", async () => { throw new Error("audit unavailable"); }),
    }));
    await expect(service(failing).create(caller, { documentId })).rejects.toThrow();
    expect(await linkRows(documentId)).toBe(0);
  });

  it("hides another user's My Space document and writes nothing", async () => {
    const { documentId, workspaceId } = await mySpaceDocument();
    const stranger = newIdentity("Stranger");
    await expect(service().create(callerFromIdentity(stranger), { documentId }))
      .rejects.toMatchObject({ code: "WORKSPACE_ACCESS_DENIED" });
    expect(await linkRows(documentId)).toBe(0);
    expect(await auditRows(workspaceId, "DOCUMENT_SHARE_LINK_CREATED")).toBe(0);
  });

  it("refuses a Team document", async () => {
    const { source, folderId } = await createSourceFixture(pool);
    const { documentId } = await createDocumentFixture(pool, source.id, folderId);
    await expect(service().create(fixtureCaller(), { documentId })).rejects.toMatchObject({ code: "SHARE_LINK_NOT_PERSONAL" });
    expect(await linkRows(documentId)).toBe(0);
  });

  it("shares SOURCE_MANAGED content: ownership decides writing, not sharing", async () => {
    const { owner, caller, workspaceId } = await mySpaceDocument();
    const sourceId = uuidv7();
    const folderId = uuidv7();
    const now = new Date();
    await new MariaDbUnitOfWork(pool).run(async (repositories) => {
      await repositories.sources.insert({
        id: sourceId, name: "Synced Folder", workspaceId, sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", status: "ACTIVE", syncVersion: 0,
        createdBy: owner.id, updatedBy: owner.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
      await repositories.tree.insert({ id: folderId, sourceId, parentId: null, nodeType: "FOLDER", name: "Folder", documentId: null, position: 0, status: "ACTIVE", updatedBy: owner.id, archivedBy: null, archivedAt: null });
    });
    const { documentId } = await createDocumentForAnySource(pool, sourceId, folderId, owner);
    await expect(service().create(caller, { documentId })).resolves.toMatchObject({ active: true });
  });

  it("allows ten active links, refuses the eleventh, and frees a slot on revoke", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const shares = service();
    const links = [];
    for (let index = 0; index < 10; index += 1) links.push(await shares.create(caller, { documentId }));
    await expect(shares.create(caller, { documentId })).rejects.toMatchObject({ code: "SHARE_LINK_LIMIT_REACHED" });
    await shares.revoke(caller, links[0].id);
    await expect(shares.create(caller, { documentId })).resolves.toMatchObject({ active: true });
  });

  it("rejects an expiry outside the allowed set", async () => {
    const { caller, documentId } = await mySpaceDocument();
    await expect(service().create(caller, { documentId, expiresInDays: 2 })).rejects.toMatchObject({ code: "INVALID_SHARE_LINK_EXPIRY" });
  });
});

describe("DocumentShareService.list and revoke (share-link spec §5.4)", () => {
  it("lists every link, revoked ones marked inactive, each with its path", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const shares = service();
    const kept = await shares.create(caller, { documentId, label: "kept" });
    const revoked = await shares.create(caller, { documentId, label: "revoked" });
    await shares.revoke(caller, revoked.id);
    const listed = await shares.list(caller, documentId);
    expect(listed.map((link) => [link.label, link.active, link.path])).toEqual([
      ["revoked", false, revoked.path],
      ["kept", true, kept.path],
    ]);
  });

  it("hides the list from anyone but the My Space owner", async () => {
    const { documentId } = await mySpaceDocument();
    await expect(service().list(callerFromIdentity(newIdentity("Stranger")), documentId)).rejects.toMatchObject({ code: "WORKSPACE_ACCESS_DENIED" });
  });

  it("lets only the creator revoke, and revoking twice records one event", async () => {
    const { caller, documentId, workspaceId } = await mySpaceDocument();
    const shares = service();
    const link = await shares.create(caller, { documentId });
    await expect(shares.revoke(callerFromIdentity(newIdentity("Stranger")), link.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
    await shares.revoke(caller, link.id);
    await shares.revoke(caller, link.id);
    expect(await auditRows(workspaceId, "DOCUMENT_SHARE_LINK_REVOKED")).toBe(1);
  });
});

describe("DocumentShareService.readShared (share-link spec §5.2, §5.3, §6.1)", () => {
  it("returns the current revision and who shared it, without any caller", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const shares = service();
    const link = await shares.create(caller, { documentId });
    await expect(shares.readShared(tokenOf(link.path))).resolves.toMatchObject({
      title: "Shared Runbook", markdown: "first body", sharedByName: "Share Owner",
    });
  });

  it("serves the current revision's metadata, for the shared download (shared download spec)", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const shares = service();
    const link = await shares.create(caller, { documentId });
    await expect(shares.readShared(tokenOf(link.path))).resolves.toMatchObject({ metadata: {} });
  });

  it("serves a revision's non-empty metadata unchanged", async () => {
    const { caller, documentId, revisionId } = await mySpaceDocument();
    const shares = service();
    const token = tokenOf((await shares.create(caller, { documentId })).path);
    const metadata = { tags: ["ops"], owner: "team-a" };
    await new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool)).createRevision(caller, {
      documentId, expectedCurrentRevisionId: revisionId, title: "Shared Runbook v2", markdown: "second body", metadata,
    });
    const view = await shares.readShared(token);
    expect(view).toMatchObject({ metadata });
  });

  it("carries the document's page icon to the shared page", async () => {
    const { caller, documentId, owner } = await mySpaceDocument();
    await new MariaDbUnitOfWork(pool).run((repositories) => repositories.documents.updatePageIcon(documentId, "📌", owner.id));
    const shares = service();
    const link = await shares.create(caller, { documentId });
    await expect(shares.readShared(tokenOf(link.path))).resolves.toMatchObject({ pageIcon: "📌" });
  });

  it("follows the owner's edits (A2)", async () => {
    const { caller, documentId, revisionId } = await mySpaceDocument();
    const shares = service();
    const token = tokenOf((await shares.create(caller, { documentId })).path);
    await new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool)).createRevision(caller, {
      documentId, expectedCurrentRevisionId: revisionId, title: "Shared Runbook v2", markdown: "second body", metadata: {},
    });
    await expect(shares.readShared(token)).resolves.toMatchObject({ title: "Shared Runbook v2", markdown: "second body" });
  });

  it.each([
    ["revoked", async (context: Awaited<ReturnType<typeof mySpaceDocument>>, linkId: string) => {
      await service().revoke(context.caller, linkId);
    }],
    ["expired", async (_: unknown, linkId: string) => {
      await pool.query(
        "UPDATE document_share_links SET created_at = NOW(6) - INTERVAL 2 DAY, expires_at = NOW(6) - INTERVAL 1 SECOND WHERE id = ?", [linkId]);
    }],
    ["document archived", async (context: Awaited<ReturnType<typeof mySpaceDocument>>) => {
      await new MariaDbUnitOfWork(pool).run((repositories) => repositories.documents.updateStatus(context.documentId, "ARCHIVED", context.owner.id));
    }],
    ["source archived", async (context: Awaited<ReturnType<typeof mySpaceDocument>>) => {
      await new MariaDbUnitOfWork(pool).run((repositories) => repositories.sources.updateStatus(context.sourceId, "ARCHIVED", context.owner.id));
    }],
    ["creator lost access", async (context: Awaited<ReturnType<typeof mySpaceDocument>>) => {
      await pool.query("DELETE FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?", [context.workspaceId, context.owner.id]);
    }],
  ] as const)("refuses a link once %s", async (_, invalidate) => {
    const context = await mySpaceDocument();
    const shares = service();
    const link = await shares.create(context.caller, { documentId: context.documentId });
    await invalidate(context, link.id);
    await expect(shares.readShared(tokenOf(link.path))).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  });

  it("refuses an unknown UUIDv4 and a malformed token alike, and a malformed one never reaches the database", async () => {
    const counting = overriding(() => ({}));
    await expect(service(counting).readShared("not-a-token")).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
    await expect(service(counting).readShared(uuidv7())).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
    expect(counting.runs).toBe(0);
    await expect(service().readShared(crypto.randomUUID())).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  });

  it("counts views per link per day without identifying anyone", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const shares = service();
    const link = await shares.create(caller, { documentId });
    for (let index = 0; index < 3; index += 1) await shares.readShared(tokenOf(link.path));
    const rows = await pool.query<{ view_count: unknown }[]>("SELECT view_count FROM document_share_link_views WHERE share_link_id = ?", [link.id]);
    expect(rows.map((row) => Number(row.view_count))).toEqual([3]);
    expect((await shares.list(caller, documentId))[0].totalViews).toBe(3);
  });

  it("still serves the document when the view count cannot be written (A5)", async () => {
    const { caller, documentId } = await mySpaceDocument();
    const link = await service().create(caller, { documentId });
    const failing = overriding((repositories) => ({
      shareLinks: replacing(repositories.shareLinks, "recordView", async () => { throw new Error("views unavailable"); }),
    }));
    await expect(service(failing).readShared(tokenOf(link.path))).resolves.toMatchObject({ title: "Shared Runbook" });
  });
});

describe("share links and the rest of the system (share-link spec §6.2, §9.3, §13)", () => {
  function importServices() {
    const unitOfWork = new MariaDbUnitOfWork(pool);
    return {
      create: new CreateFolderImportService(unitOfWork, { limits: DEFAULT_IMPORT_LIMITS }),
      upload: new UploadFolderImportEntriesService(unitOfWork, { limits: DEFAULT_IMPORT_LIMITS }),
      finalize: new FinalizeFolderImportService(unitOfWork, { limits: DEFAULT_IMPORT_LIMITS }),
      apply: new ApplyFolderImportService(unitOfWork, {}),
    };
  }

  function markdown(text: string) {
    const bytes = new TextEncoder().encode(text);
    return { manifest: { uploadKey: `m-${uuidv7().slice(-8)}`, relativePath: "docs/readme.md", kind: "MARKDOWN" as const, size: bytes.byteLength }, bytes };
  }

  async function readySnapshot(caller: ReturnType<typeof callerFromIdentity>, start: { snapshotId: string }, entry: ReturnType<typeof markdown>) {
    const services = importServices();
    await services.upload.upload(caller, { snapshotId: start.snapshotId, entries: [{ uploadKey: entry.manifest.uploadKey, bytes: entry.bytes }] });
    await services.finalize.finalize(caller, start.snapshotId);
    return start.snapshotId;
  }

  it("resync apply and link creation on the same folder source never deadlock", async () => {
    const { caller, workspaceId } = await mySpaceDocument();
    const services = importServices();
    const first = markdown("# Readme\n\nversion 0\n");
    const initial = await services.create.createInitial(caller, { workspaceId, sourceName: "Synced Wiki", rootName: "wiki", manifest: [first.manifest] });
    const applied = await services.apply.apply(caller, await readySnapshot(caller, initial, first));
    if (applied.kind !== "APPLIED") throw new Error("expected the initial import to apply");
    const rows = await pool.query<{ id: unknown }[]>("SELECT id FROM knowledge_documents WHERE source_id = ?", [applied.sourceId]);
    const documentId = String(rows[0].id);

    for (let round = 1; round <= 3; round += 1) {
      const entry = markdown(`# Readme\n\nversion ${round}\n`);
      const snapshotId = await readySnapshot(caller, await services.create.createResync(caller, { sourceId: applied.sourceId, rootName: "wiki", manifest: [entry.manifest] }), entry);
      // Resync apply locks Snapshot → Source → Workspace; create locks Source → Workspace.
      const [resync, link] = await Promise.all([services.apply.apply(caller, snapshotId), service().create(caller, { documentId })]);
      expect(resync.kind).toBe("APPLIED");
      await expect(service().readShared(tokenOf(link.path))).resolves.toMatchObject({ markdown: expect.stringContaining(`version ${round}`) });
    }
  });

  it("gives a Hub user who holds the link nothing beyond the link itself", async () => {
    const { caller, documentId, workspaceId } = await mySpaceDocument();
    const token = tokenOf((await service().create(caller, { documentId })).path);
    const holder = newIdentity("Link Holder");
    await new MariaDbUnitOfWork(pool).run((repositories) => repositories.users.upsertIdentity(holder));
    const holderCaller = callerFromIdentity(holder);
    await expect(service().readShared(token)).resolves.toMatchObject({ title: "Shared Runbook" });

    const unitOfWork = new MariaDbUnitOfWork(pool);
    const workspaces = new WorkspaceQueryService(unitOfWork);
    expect((await workspaces.listWorkspaces(holderCaller)).map((workspace) => workspace.id)).not.toContain(workspaceId);
    const searching = new KnowledgeSearchService(unitOfWork, workspaces);
    const query = { q: "Shared Runbook", scope: { kind: "all" as const } };
    // The owner finds it, so the holder's empty result means something.
    expect((await searching.search(caller, query)).hits.map((hit) => hit.documentId)).toContain(documentId);
    expect((await searching.search(holderCaller, query)).hits.map((hit) => hit.documentId)).not.toContain(documentId);
    await expect(new KnowledgeQueryServiceImpl(unitOfWork).getDocument(holderCaller, documentId)).rejects.toMatchObject({ code: "WORKSPACE_ACCESS_DENIED" });
  });
});

it("restricts only live general links on the owner's document, preserving named access and history", async () => {
  const { caller, documentId, workspaceId } = await mySpaceDocument();
  const other = await mySpaceDocument();
  const shares = service();
  const expired = await service(undefined, () => new Date(Date.now() - 2 * 86400000)).create(caller, { documentId, expiresInDays: 1 });
  const named = await shares.create(caller, { documentId, recipients: [other.owner.id] });
  const first = await shares.create(caller, { documentId });
  const second = await shares.create(caller, { documentId });
  await expect(shares.restrictDocument(other.caller, documentId)).rejects.toThrow();
  expect((await shares.list(caller, documentId)).filter(item => item.active)).toHaveLength(3);
  await shares.restrictDocument(caller, documentId);
  await shares.restrictDocument(caller, documentId);
  const links = await shares.list(caller, documentId);
  expect(links.filter(item => item.active).map(item => item.id)).toEqual([named.id]);
  expect(links.filter(item => item.revokedAt).map(item => item.id).sort()).toEqual([first.id, second.id].sort());
  expect(links.find(item => item.id === expired.id)?.revokedAt).toBeNull();
  expect(await auditRows(workspaceId, "DOCUMENT_SHARE_LINK_REVOKED")).toBe(2);
});

it("rolls back all restrictions when the second audit write fails", async () => {
  const { caller, documentId, workspaceId } = await mySpaceDocument();
  const shares = service();
  await shares.create(caller, { documentId });
  await shares.create(caller, { documentId });
  let writes = 0;
  const failing = service(overriding(repositories => ({
    auditEvents: replacing(repositories.auditEvents, "append", async (event: Parameters<typeof repositories.auditEvents.append>[0]) => {
      if (++writes === 2) throw new Error("audit unavailable");
      await repositories.auditEvents.append(event);
    }),
  })));
  await expect(failing.restrictDocument(caller, documentId)).rejects.toThrow();
  expect(writes).toBe(2);
  expect((await shares.list(caller, documentId)).filter(item => item.active)).toHaveLength(2);
  expect(await auditRows(workspaceId, "DOCUMENT_SHARE_LINK_REVOKED")).toBe(0);
});

it("serializes simultaneous restrictions and single revocation without duplicate audit events", async () => {
  const { caller, documentId, workspaceId } = await mySpaceDocument();
  const synced = { ...caller, identitySynced: true as const };
  const shares = service();
  const first = await shares.create(synced, { documentId });
  await shares.create(synced, { documentId });
  await Promise.all([
    shares.restrictDocument(synced, documentId),
    shares.revoke(synced, first.id),
    shares.restrictDocument(synced, documentId),
  ]);
  expect((await shares.list(synced, documentId)).every(item => !item.active)).toBe(true);
  expect(await auditRows(workspaceId, "DOCUMENT_SHARE_LINK_REVOKED")).toBe(2);
});
