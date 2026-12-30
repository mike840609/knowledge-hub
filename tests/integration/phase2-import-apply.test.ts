import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { CreateFolderImportService, type ImportManifestEntry } from "@/modules/sources/application/create-folder-import";
import { UploadFolderImportEntriesService } from "@/modules/sources/application/upload-folder-import-entries";
import { FinalizeFolderImportService } from "@/modules/sources/application/finalize-folder-import";
import { adoptSourceExternalIds } from "@/modules/sources/application/source-entry-mapping-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { ApplyFolderImportService } from "@/modules/sources/application/apply-folder-import";
import { DEFAULT_IMPORT_LIMITS } from "@/modules/sources/domain/import-limits";
import { hashImportPlan } from "@/modules/sources/domain/import-integrity";
import type { FolderImportPlan } from "@/modules/sources/domain/import-plan";
import { createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

let pool: Pool;
const now = new Date("2026-09-12T13:00:00.000Z");
const clock = () => new Date(now);

beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });
beforeEach(async () => {
  await pool.query("DELETE FROM source_import_snapshot_entries");
  await pool.query("DELETE FROM source_import_snapshots");
});

function services() {
  const uow = new MariaDbUnitOfWork(pool);
  return {
    create: new CreateFolderImportService(uow, { limits: DEFAULT_IMPORT_LIMITS, now: clock }),
    upload: new UploadFolderImportEntriesService(uow, { limits: DEFAULT_IMPORT_LIMITS, now: clock }),
    finalize: new FinalizeFolderImportService(uow, { limits: DEFAULT_IMPORT_LIMITS, now: clock }),
    apply: new ApplyFolderImportService(uow, { now: clock }),
  };
}

function markdown(path: string, bytes: Uint8Array): ImportManifestEntry {
  return { uploadKey: "m1", relativePath: path, kind: "MARKDOWN", size: bytes.byteLength };
}

async function readyInitial(workspaceId: string, path = "docs/readme.md", text = "# Readme\n\nbody\n") {
  const { create, upload, finalize } = services();
  const bytes = new TextEncoder().encode(text);
  const session = await create.createInitial(fixtureCaller(), { workspaceId, sourceName: "Imported Wiki", rootName: "wiki", manifest: [markdown(path, bytes)] });
  await upload.upload(fixtureCaller(), { snapshotId: session.snapshotId, entries: [{ uploadKey: "m1", bytes }] });
  await finalize.finalize(fixtureCaller(), session.snapshotId);
  return session.snapshotId;
}

async function readyResync(sourceId: string, path = "docs/readme.md", text = "# Readme\n\nbody\n") {
  const { create, upload, finalize } = services();
  const bytes = new TextEncoder().encode(text);
  const session = await create.createResync(fixtureCaller(), { sourceId, rootName: "wiki", manifest: [markdown(path, bytes)] });
  await upload.upload(fixtureCaller(), { snapshotId: session.snapshotId, entries: [{ uploadKey: "m1", bytes }] });
  await finalize.finalize(fixtureCaller(), session.snapshotId);
  return session.snapshotId;
}

async function readyResyncFiles(sourceId: string, files: { path: string; text: string }[]) {
  const { create, upload, finalize } = services();
  const manifest = files.map((file, index) => {
    const bytes = new TextEncoder().encode(file.text);
    return { manifest: { uploadKey: `f${index}`, relativePath: file.path, kind: "MARKDOWN", size: bytes.byteLength } as ImportManifestEntry, bytes };
  });
  const session = await create.createResync(fixtureCaller(), { sourceId, rootName: "wiki", manifest: manifest.map((entry) => entry.manifest) });
  await upload.upload(fixtureCaller(), { snapshotId: session.snapshotId, entries: manifest.map((entry, index) => ({ uploadKey: `f${index}`, bytes: entry.bytes })) });
  const preview = await finalize.finalize(fixtureCaller(), session.snapshotId);
  return { snapshotId: session.snapshotId, preview };
}

async function readyInitialFiles(workspaceId: string, files: { path: string; text: string }[]) {
  const { create, upload, finalize, apply } = services();
  const manifest = files.map((file, index) => {
    const bytes = new TextEncoder().encode(file.text);
    return { manifest: { uploadKey: `f${index}`, relativePath: file.path, kind: "MARKDOWN", size: bytes.byteLength } as ImportManifestEntry, bytes };
  });
  const session = await create.createInitial(fixtureCaller(), { workspaceId, sourceName: "Imported Wiki", rootName: "wiki", manifest: manifest.map((entry) => entry.manifest) });
  await upload.upload(fixtureCaller(), { snapshotId: session.snapshotId, entries: manifest.map((entry, index) => ({ uploadKey: `f${index}`, bytes: entry.bytes })) });
  await finalize.finalize(fixtureCaller(), session.snapshotId);
  const result = await apply.apply(fixtureCaller(), session.snapshotId);
  if (result.kind !== "APPLIED") throw new Error("expected initial APPLIED");
  return result.sourceId;
}

describe("Phase 2 folder import Apply", () => {
  it("creates an initial SOURCE_MANAGED Source atomically at version 1 with one APPLIED SyncRun", async () => {
    const fixture = await createSourceFixture(pool);
    const snapshotId = await readyInitial(fixture.workspaceId);
    const result = await services().apply.apply(fixtureCaller(), snapshotId);
    expect(result).toMatchObject({ kind: "APPLIED", resultVersion: 1, alreadyApplied: false });
    if (result.kind !== "APPLIED") throw new Error("expected APPLIED");

    const source = (await pool.query<{ source_type:string; ownership:string; sync_version:number }[]>("SELECT source_type,ownership,sync_version FROM knowledge_sources WHERE id=?", [result.sourceId]))[0];
    expect(source).toEqual({ source_type: "FOLDER_SYNC", ownership: "SOURCE_MANAGED", sync_version: 1 });
    expect(await pool.query("SELECT id FROM knowledge_documents WHERE source_id=?", [result.sourceId])).toHaveLength(1);
    expect(await pool.query("SELECT id FROM sync_runs WHERE source_id=? AND status='APPLIED'", [result.sourceId])).toHaveLength(1);
    expect((await pool.query<{ state:string; result_source_id:string; result_version:number }[]>("SELECT state,result_source_id,result_version FROM source_import_snapshots WHERE id=?", [snapshotId]))[0]).toEqual({ state:"APPLIED", result_source_id:result.sourceId, result_version:1 });
  });

  it("returns idempotent success for a second Apply without another version increment or SyncRun", async () => {
    const fixture = await createSourceFixture(pool);
    const snapshotId = await readyInitial(fixture.workspaceId);
    const first = await services().apply.apply(fixtureCaller(), snapshotId);
    const second = await services().apply.apply(fixtureCaller(), snapshotId);
    if (first.kind !== "APPLIED") throw new Error("expected APPLIED");
    expect(second).toMatchObject({ kind:"APPLIED", alreadyApplied:true, resultVersion:1, runId:first.runId });
    expect(await pool.query("SELECT id FROM sync_runs WHERE source_id=?", [first.sourceId])).toHaveLength(1);
    expect((await pool.query<{ sync_version:number }[]>("SELECT sync_version FROM knowledge_sources WHERE id=?", [first.sourceId]))[0].sync_version).toBe(1);
  });

  it("advances a no-op resync exactly once without creating another Revision", async () => {
    const fixture = await createSourceFixture(pool);
    const initialId = await readyInitial(fixture.workspaceId);
    const initial = await services().apply.apply(fixtureCaller(), initialId);
    if (initial.kind !== "APPLIED") throw new Error("expected APPLIED");
    const before = Number((await pool.query<{ count:unknown }[]>("SELECT COUNT(*) AS count FROM knowledge_revisions r JOIN knowledge_documents d ON d.id=r.document_id WHERE d.source_id=?", [initial.sourceId]))[0].count);

    const resyncId = await readyResync(initial.sourceId);
    const resync = await services().apply.apply(fixtureCaller(), resyncId);
    expect(resync).toMatchObject({ kind:"APPLIED", resultVersion:2, alreadyApplied:false });
    const after = Number((await pool.query<{ count:unknown }[]>("SELECT COUNT(*) AS count FROM knowledge_revisions r JOIN knowledge_documents d ON d.id=r.document_id WHERE d.source_id=?", [initial.sourceId]))[0].count);
    expect(after).toBe(before);
    expect(await pool.query("SELECT id FROM sync_runs WHERE source_id=? AND status='APPLIED'", [initial.sourceId])).toHaveLength(2);
    const summaries = await pool.query<{ summary: unknown }[]>(
      "SELECT summary FROM sync_runs WHERE source_id=? AND status='APPLIED' ORDER BY result_version",
      [initial.sourceId],
    );
    expect(summaries).toHaveLength(2);
    const parseChanged = (value: unknown) =>
      (typeof value === "string" ? (JSON.parse(value) as { changed: unknown }) : (value as { changed: unknown })).changed;
    // Initial import added content; the resync was a genuine no-op.
    expect(parseChanged(summaries[0].summary)).toBe(true);
    expect(parseChanged(summaries[1].summary)).toBe(false);
  });

  it("advances sync_version exactly once per Confirm regardless of entry count (§16/§25.2)", async () => {
    const fixture = await createSourceFixture(pool);
    const sourceId = await readyInitialFiles(fixture.workspaceId, [
      { path: "docs/a.md", text: "# A\n\nbody a\n" },
      { path: "docs/b.md", text: "# B\n\nbody b\n" },
      { path: "docs/c.md", text: "# C\n\nbody c\n" },
      { path: "docs/d.md", text: "# D\n\nbody d\n" },
      { path: "docs/e.md", text: "# E\n\nbody e\n" },
    ]);
    expect((await pool.query<{ sync_version: number }[]>("SELECT sync_version FROM knowledge_sources WHERE id=?", [sourceId]))[0].sync_version).toBe(1);
    expect(await pool.query("SELECT id FROM sync_runs WHERE source_id=? AND status='APPLIED'", [sourceId])).toHaveLength(1);

    const resync = await readyResyncFiles(sourceId, [
      { path: "docs/a.md", text: "# A\n\nbody a changed\n" },
      { path: "docs/b.md", text: "# B\n\nbody b\n" },
      { path: "docs/c.md", text: "# C\n\nbody c\n" },
      { path: "docs/d.md", text: "# D\n\nbody d\n" },
      { path: "docs/e.md", text: "# E\n\nbody e\n" },
      { path: "docs/f.md", text: "# F\n\nbody f\n" },
    ]);
    const result = await services().apply.apply(fixtureCaller(), resync.snapshotId);
    expect(result).toMatchObject({ kind: "APPLIED", resultVersion: 2, alreadyApplied: false });
    expect((await pool.query<{ sync_version: number }[]>("SELECT sync_version FROM knowledge_sources WHERE id=?", [sourceId]))[0].sync_version).toBe(2);
    expect(await pool.query("SELECT id FROM sync_runs WHERE source_id=? AND status='APPLIED'", [sourceId])).toHaveLength(2);
  });

  it("marks a stale competing Preview and records FAILED without mutating Knowledge", async () => {
    const fixture = await createSourceFixture(pool);
    const initialId = await readyInitial(fixture.workspaceId);
    const initial = await services().apply.apply(fixtureCaller(), initialId);
    if (initial.kind !== "APPLIED") throw new Error("expected APPLIED");

    const firstId = await readyResync(initial.sourceId, "docs/readme.md", "# Readme\n\nfirst\n");
    const secondId = await readyResync(initial.sourceId, "docs/readme.md", "# Readme\n\nsecond\n");
    const first = await services().apply.apply(fixtureCaller(), firstId);
    expect(first).toMatchObject({ kind:"APPLIED", resultVersion:2 });
    const revisionCount = Number((await pool.query<{ count:unknown }[]>("SELECT COUNT(*) AS count FROM knowledge_revisions r JOIN knowledge_documents d ON d.id=r.document_id WHERE d.source_id=?", [initial.sourceId]))[0].count);

    const second = await services().apply.apply(fixtureCaller(), secondId);
    expect(second).toMatchObject({ kind:"VERSION_CONFLICT", sourceId:initial.sourceId, currentVersion:2 });
    expect((await pool.query<{ state:string }[]>("SELECT state FROM source_import_snapshots WHERE id=?", [secondId]))[0].state).toBe("STALE");
    expect(Number((await pool.query<{ count:unknown }[]>("SELECT COUNT(*) AS count FROM knowledge_revisions r JOIN knowledge_documents d ON d.id=r.document_id WHERE d.source_id=?", [initial.sourceId]))[0].count)).toBe(revisionCount);
    expect(await pool.query("SELECT id FROM sync_runs WHERE source_id=? AND status='FAILED'", [initial.sourceId])).toHaveLength(1);
  });

  it("applies RESTORED+MOVED when the old parent folder is archived", async () => {
    const fixture = await createSourceFixture(pool);
    const movedBody = "# Archived Move\n\nsame body\n";
    const sourceId = await readyInitialFiles(fixture.workspaceId, [
      { path: "old/a.md", text: movedBody },
      { path: "keep.md", text: "# Keep\n\nkeep body\n" },
    ]);
    const before = (await pool.query<{ id: string }[]>("SELECT id FROM knowledge_documents WHERE source_id=?", [sourceId]));
    expect(before).toHaveLength(2);
    const movedDocumentId = String((await pool.query<{ document_id: string }[]>(
      "SELECT e.document_id FROM source_entries e WHERE e.source_id=? AND e.source_path=?", [sourceId, "old/a.md"],
    ))[0].document_id);

    const archived = await readyResyncFiles(sourceId, [{ path: "keep.md", text: "# Keep\n\nkeep body\n" }]);
    const archivedApply = await services().apply.apply(fixtureCaller(), archived.snapshotId);
    expect(archivedApply).toMatchObject({ kind: "APPLIED", resultVersion: 2 });
    expect((await pool.query<{ status: string }[]>("SELECT status FROM knowledge_documents WHERE id=?", [movedDocumentId]))[0].status).toBe("ARCHIVED");

    const revived = await readyResyncFiles(sourceId, [
      { path: "new/a.md", text: movedBody },
      { path: "keep.md", text: "# Keep\n\nkeep body\n" },
    ]);
    expect(revived.preview.hasBlockers).toBe(false);
    const movedChange = revived.preview.changes.find((change) => change.sourcePath === "new/a.md");
    expect(movedChange?.labels).toContain("RESTORED");
    expect(movedChange?.labels).toContain("MOVED");

    const result = await services().apply.apply(fixtureCaller(), revived.snapshotId);
    expect(result).toMatchObject({ kind: "APPLIED", resultVersion: 3, alreadyApplied: false });

    expect((await pool.query<{ status: string }[]>("SELECT status FROM knowledge_documents WHERE id=?", [movedDocumentId]))[0].status).toBe("ACTIVE");
    const entry = (await pool.query<{ source_path: string; status: string }[]>("SELECT source_path,status FROM source_entries WHERE source_id=? AND document_id=?", [sourceId, movedDocumentId]))[0];
    expect(entry).toMatchObject({ source_path: "new/a.md", status: "ACTIVE" });
    const node = (await pool.query<{ status: string; parent_id: string | null }[]>("SELECT status,parent_id FROM knowledge_tree_nodes WHERE source_id=? AND document_id=?", [sourceId, movedDocumentId]))[0];
    expect(node.status).toBe("ACTIVE");
    const parent = (await pool.query<{ name: string | null; status: string }[]>("SELECT name,status FROM knowledge_tree_nodes WHERE id=?", [node.parent_id]))[0];
    expect(parent.status).toBe("ACTIVE");
    expect((await pool.query<{ status: string }[]>("SELECT status FROM source_entries WHERE source_id=? AND source_path=?", [sourceId, "old"]))[0].status).toBe("ARCHIVED");
  });

  it("blocks a file replaced by a folder at Preview and refuses Apply without touching canonical state", async () => {
    const fixture = await createSourceFixture(pool);
    const initialId = await readyInitial(fixture.workspaceId, "guide.md", "# Guide\n");
    const initial = await services().apply.apply(fixtureCaller(), initialId);
    if (initial.kind !== "APPLIED") throw new Error("expected APPLIED");

    const replacement = await readyResyncFiles(initial.sourceId, [{ path: "guide.md/child.md", text: "# Child\n" }]);
    expect(replacement.preview.hasBlockers).toBe(true);
    const blocker = replacement.preview.changes.flatMap((change) => change.diagnostics).find((diagnostic) => diagnostic.code === "SOURCE_PATH_TYPE_CONFLICT");
    expect(blocker?.severity).toBe("BLOCKING");
    expect(blocker?.sourcePath).toBe("guide.md");

    await expect(services().apply.apply(fixtureCaller(), replacement.snapshotId)).rejects.toMatchObject({ code: "IMPORT_SNAPSHOT_BLOCKED" });
    expect((await pool.query<{ sync_version: number }[]>("SELECT sync_version FROM knowledge_sources WHERE id=?", [initial.sourceId]))[0].sync_version).toBe(1);
    expect(await pool.query<{ source_path: string; entry_type: string; status: string }[]>(
      "SELECT source_path,entry_type,status FROM source_entries WHERE source_id=? ORDER BY source_path",
      [initial.sourceId],
    )).toEqual([{ source_path: "guide.md", entry_type: "DOCUMENT", status: "ACTIVE" }]);
  });

  it("blocks a folder replaced by a file at Preview and refuses Apply without touching canonical state", async () => {
    const fixture = await createSourceFixture(pool);
    const sourceId = await readyInitialFiles(fixture.workspaceId, [{ path: "guide.md/child.md", text: "# Child\n" }]);

    const replacement = await readyResyncFiles(sourceId, [{ path: "guide.md", text: "# Guide\n" }]);
    expect(replacement.preview.hasBlockers).toBe(true);
    const blocker = replacement.preview.changes.flatMap((change) => change.diagnostics).find((diagnostic) => diagnostic.code === "SOURCE_PATH_TYPE_CONFLICT");
    expect(blocker?.severity).toBe("BLOCKING");
    expect(blocker?.sourcePath).toBe("guide.md");

    await expect(services().apply.apply(fixtureCaller(), replacement.snapshotId)).rejects.toMatchObject({ code: "IMPORT_SNAPSHOT_BLOCKED" });
    expect((await pool.query<{ sync_version: number }[]>("SELECT sync_version FROM knowledge_sources WHERE id=?", [sourceId]))[0].sync_version).toBe(1);
  });

  it("applies a clean second no-op sync after the same content is resubmitted", async () => {
    const fixture = await createSourceFixture(pool);
    const initialId = await readyInitial(fixture.workspaceId, "guide.md", "# Guide\n");
    const initial = await services().apply.apply(fixtureCaller(), initialId);
    if (initial.kind !== "APPLIED") throw new Error("expected APPLIED");

    const resync = await readyResyncFiles(initial.sourceId, [{ path: "guide.md", text: "# Guide\n" }]);
    expect(resync.preview.hasBlockers).toBe(false);
    const result = await services().apply.apply(fixtureCaller(), resync.snapshotId);
    expect(result).toMatchObject({ kind: "APPLIED", resultVersion: 2, alreadyApplied: false });
  });
});

describe("Phase 2 persisted plan references staging entries (issue #9 item 3)", () => {
  async function readPlan(snapshotId: string): Promise<FolderImportPlan> {
    const rows = await pool.query<{ plan: unknown }[]>("SELECT plan FROM source_import_snapshots WHERE id=?", [snapshotId]);
    const raw = rows[0].plan;
    return (typeof raw === "string" ? JSON.parse(raw) : raw) as FolderImportPlan;
  }

  async function writePlan(snapshotId: string, plan: FolderImportPlan): Promise<void> {
    await pool.query("UPDATE source_import_snapshots SET plan=?, plan_hash=? WHERE id=?", [JSON.stringify(plan), hashImportPlan(plan), snapshotId]);
  }

  it("persists document bodies by uploadKey reference instead of embedding Markdown", async () => {
    const fixture = await createSourceFixture(pool);
    const body = "# Guide\n\n" + "content line\n".repeat(200);
    const snapshotId = await readyInitial(fixture.workspaceId, "guide.md", body);
    const plan = await readPlan(snapshotId);
    expect(plan.documents.create).toHaveLength(1);
    const content = plan.documents.create[0].content;
    expect(content).toMatchObject({ uploadKey: "m1", title: "Guide" });
    expect(content).not.toHaveProperty("markdown");
    expect(JSON.stringify(plan)).not.toContain("content line");
  });

  it("rejects Apply when the referenced entry content hash no longer matches", async () => {
    const fixture = await createSourceFixture(pool);
    const snapshotId = await readyInitial(fixture.workspaceId, "guide.md", "# Guide\n");
    const plan = await readPlan(snapshotId);
    const content = plan.documents.create[0].content;
    if (!("uploadKey" in content)) throw new Error("expected reference content");
    plan.documents.create[0].content = { ...content, contentHash: "tampered" };
    await writePlan(snapshotId, plan);
    await expect(services().apply.apply(fixtureCaller(), snapshotId)).rejects.toMatchObject({ code: "IMPORT_SNAPSHOT_INTEGRITY_MISMATCH" });
  });

  it("rejects Apply when the referenced staging entry is unknown", async () => {
    const fixture = await createSourceFixture(pool);
    const snapshotId = await readyInitial(fixture.workspaceId, "guide.md", "# Guide\n");
    const plan = await readPlan(snapshotId);
    const content = plan.documents.create[0].content;
    if (!("uploadKey" in content)) throw new Error("expected reference content");
    plan.documents.create[0].content = { ...content, uploadKey: "missing" };
    await writePlan(snapshotId, plan);
    await expect(services().apply.apply(fixtureCaller(), snapshotId)).rejects.toMatchObject({ code: "IMPORT_SNAPSHOT_INTEGRITY_MISMATCH" });
  });

  it("applies v2 plans with embedded Markdown payloads", async () => {
    const fixture = await createSourceFixture(pool);
    const body = "# Guide\n\nlegacy body\n";
    const snapshotId = await readyInitial(fixture.workspaceId, "guide.md", body);
    const plan = await readPlan(snapshotId);
    const content = plan.documents.create[0].content;
    if (!("uploadKey" in content)) throw new Error("expected reference content");
    const entries = await pool.query<{ markdown: unknown }[]>(
      "SELECT markdown FROM source_import_snapshot_entries WHERE snapshot_id=? AND upload_key=?",
      [snapshotId, content.uploadKey],
    );
    const markdown = String(entries[0].markdown);
    plan.documents.create[0].content = { title: content.title, markdown, metadata: content.metadata, contentHash: content.contentHash };
    await writePlan(snapshotId, plan);
    const result = await services().apply.apply(fixtureCaller(), snapshotId);
    expect(result).toMatchObject({ kind: "APPLIED", resultVersion: 1 });
    if (result.kind !== "APPLIED") throw new Error("expected APPLIED");
    const revisions = await pool.query<{ markdown: unknown }[]>(
      "SELECT markdown FROM knowledge_revisions r JOIN knowledge_documents d ON d.id=r.document_id WHERE d.source_id=?",
      [result.sourceId],
    );
    expect(revisions).toHaveLength(1);
    expect(String(revisions[0].markdown)).toBe(markdown);
  });
});
describe("Phase 2 stable source identity lifecycle", () => {
  const text = (id: string | null, body = "body", owner = "platform") =>
    `---\n${id === null ? "" : `knowledge_id: ${id}\n`}title: Auth\nowner: ${owner}\n---\n${body}\n`;

  async function entries(sourceId: string) {
    return pool.query<{ id: string; document_id: string; external_id: string | null; source_path: string }[]>(
      "SELECT id,document_id,external_id,source_path FROM source_entries WHERE source_id=? AND entry_type='DOCUMENT' ORDER BY source_path", [sourceId],
    );
  }
  async function revisions(documentId: string) {
    return pool.query<{ id: string; markdown: string; metadata: unknown }[]>(
      "SELECT id,markdown,metadata FROM knowledge_revisions WHERE document_id=? ORDER BY created_at,id", [documentId],
    );
  }
  async function initial(files: { path: string; text: string }[]) {
    return readyInitialFiles((await createSourceFixture(pool)).workspaceId, files);
  }
  async function rewritePlan(snapshotId: string, update: (plan: FolderImportPlan) => void) {
    const row = (await pool.query<{ plan: unknown }[]>("SELECT plan FROM source_import_snapshots WHERE id=?", [snapshotId]))[0];
    const plan = (typeof row.plan === "string" ? JSON.parse(row.plan) : row.plan) as FolderImportPlan;
    update(plan);
    await pool.query("UPDATE source_import_snapshots SET plan=?,plan_hash=? WHERE id=?", [JSON.stringify(plan), hashImportPlan(plan), snapshotId]);
  }

  it.each(["auth.md", "security/login.md"])("adopts an identity at %s without replacing the document or creating a revision", async (path) => {
    const sourceId = await initial([{ path: "auth.md", text: text(null) }]);
    const before = (await entries(sourceId))[0];
    const beforeRevisions = await revisions(before.document_id);
    const resync = await readyResyncFiles(sourceId, [{ path, text: text("auth-001") }]);
    expect(resync.preview.hasBlockers).toBe(false);
    expect(resync.preview.changes.find((change) => change.sourcePath === path)?.identity).toEqual({ adoptedExternalId: "auth-001" });
    await services().apply.apply(fixtureCaller(), resync.snapshotId);
    expect(await entries(sourceId)).toEqual([{ ...before, external_id: "auth-001", source_path: path }]);
    expect(await revisions(before.document_id)).toEqual(beforeRevisions);
  });

  it("preserves established identity across simultaneous move and edit in a mixed source", async () => {
    const sourceId = await initial([{ path: "docs/auth.md", text: text("auth-001") }, { path: "plain.md", text: "# Plain\n" }]);
    const before = (await entries(sourceId)).find((entry) => entry.external_id === "auth-001")!;
    const resync = await readyResyncFiles(sourceId, [
      { path: "security/login.md", text: text("auth-001", "updated") },
      { path: "plain.md", text: "# Plain\n" },
      { path: "fresh.md", text: text("fresh-002", "fresh body") },
    ]);
    expect(resync.preview.hasBlockers).toBe(false);
    const change = resync.preview.changes.find((item) => item.sourcePath === "security/login.md")!;
    expect(change.labels).toEqual(expect.arrayContaining(["MOVED", "RENAMED", "UPDATED"]));
    await services().apply.apply(fixtureCaller(), resync.snapshotId);
    expect((await entries(sourceId)).find((entry) => entry.external_id === "auth-001")).toMatchObject({ document_id: before.document_id, source_path: "security/login.md" });
    expect(await revisions(before.document_id)).toHaveLength(2);
    expect(await entries(sourceId)).toHaveLength(3);
  });

  it.each(["K2", null])("blocks replacement/removal of established identity: %s", async (id) => {
    const sourceId = await initial([{ path: "auth.md", text: text("K1") }]);
    const before = await entries(sourceId);
    const resync = await readyResyncFiles(sourceId, [{ path: "auth.md", text: text(id) }]);
    expect(resync.preview.hasBlockers).toBe(true);
    expect(resync.preview.changes.flatMap((change) => change.diagnostics)).toEqual(expect.arrayContaining([expect.objectContaining({ code: "IDENTITY_CONFLICT", severity: "BLOCKING" })]));
    await expect(services().apply.apply(fixtureCaller(), resync.snapshotId)).rejects.toMatchObject({ code: "IMPORT_SNAPSHOT_BLOCKED" });
    expect(await entries(sourceId)).toEqual(before);
  });

  it("blocks duplicate incoming identities and identity/path contradictions", async () => {
    const sourceId = await initial([{ path: "a.md", text: text("A") }, { path: "b.md", text: text("B", "other") }]);
    for (const files of [
      [{ path: "a.md", text: text("A") }, { path: "b.md", text: text("A") }],
      [{ path: "b.md", text: text("A") }],
    ]) {
      const resync = await readyResyncFiles(sourceId, files);
      expect(resync.preview.hasBlockers).toBe(true);
      await expect(services().apply.apply(fixtureCaller(), resync.snapshotId)).rejects.toMatchObject({ code: "IMPORT_SNAPSHOT_BLOCKED" });
    }
  });

  it("blocks ambiguous identified adoption while retaining unidentified warning and add behavior", async () => {
    const sourceId = await initial([{ path: "a.md", text: text(null) }, { path: "b.md", text: text(null) }]);
    const identified = await readyResyncFiles(sourceId, [{ path: "new.md", text: text("K1") }]);
    expect(identified.preview.hasBlockers).toBe(true);
    expect(identified.preview.changes.flatMap((change) => change.diagnostics)).toEqual(expect.arrayContaining([expect.objectContaining({ code: "IDENTITY_ADOPTION_AMBIGUOUS" })]));
    const unidentified = await readyResyncFiles(sourceId, [{ path: "new.md", text: text(null) }]);
    expect(unidentified.preview.hasBlockers).toBe(false);
    expect(unidentified.preview.changes.find((change) => change.sourcePath === "new.md")?.labels).toContain("ADDED");
    expect(unidentified.preview.changes.flatMap((change) => change.diagnostics)).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "WARNING" })]));
  });

  it("keeps legacy revisions immutable and excludes reserved identity from subsequent real revisions", async () => {
    const sourceId = await initial([{ path: "auth.md", text: text(null) }]);
    const before = (await entries(sourceId))[0];
    const legacy = (await revisions(before.document_id))[0];
    await pool.query("UPDATE knowledge_revisions SET metadata=? WHERE id=?", [JSON.stringify({ title: "Auth", owner: "platform", knowledge_id: "auth-001" }), legacy.id]);
    const storedLegacy = await revisions(before.document_id);
    const adoption = await readyResyncFiles(sourceId, [{ path: "auth.md", text: text("auth-001") }]);
    await services().apply.apply(fixtureCaller(), adoption.snapshotId);
    expect(await revisions(before.document_id)).toEqual(storedLegacy);
    const edited = await readyResyncFiles(sourceId, [{ path: "auth.md", text: text("auth-001", "changed", "security") }]);
    await services().apply.apply(fixtureCaller(), edited.snapshotId);
    const after = await revisions(before.document_id);
    expect(after).toHaveLength(2);
    const current = after.find((revision) => revision.id !== legacy.id)!;
    expect(typeof current.metadata === "string" ? JSON.parse(current.metadata) : current.metadata).toEqual({ title: "Auth", owner: "security" });
    expect(after.find((revision) => revision.id === legacy.id)).toEqual(storedLegacy[0]);
  });

  it.each(["none", "target", "other"])("commits or rolls back move + revise + adoption atomically with drift %s", async (drift) => {
    const sourceId = await initial([{ path: "docs/auth.md", text: text("auth-001") }, { path: "other.md", text: "# Other\n" }]);
    const before = (await entries(sourceId)).find((entry) => entry.external_id === "auth-001")!;
    const resync = await readyResyncFiles(sourceId, [{ path: "security/login.md", text: text("auth-001", "edited") }, { path: "other.md", text: "# Other\n" }]);
    // Exercise executor atomicity with an explicit valid move/revise/adopt plan;
    // first-time reconciliation deliberately cannot infer a simultaneous move+edit.
    await pool.query("UPDATE source_entries SET external_id=NULL WHERE id=?", [before.id]);
    await rewritePlan(resync.snapshotId, (plan) => { plan.documents.adoptExternalId = [{ entryId: before.id, externalId: "auth-001" }]; });
    if (drift === "target") await pool.query("UPDATE source_entries SET external_id='changed' WHERE id=?", [before.id]);
    if (drift === "other") await pool.query("UPDATE source_entries SET external_id='auth-001' WHERE source_id=? AND source_path='other.md'", [sourceId]);
    const beforeApply = await entries(sourceId);
    const beforeRevisions = await revisions(before.document_id);
    const beforeTree = await pool.query("SELECT id,parent_id,position,status FROM knowledge_tree_nodes WHERE source_id=? ORDER BY id", [sourceId]);
    if (drift === "none") {
      await services().apply.apply(fixtureCaller(), resync.snapshotId);
      expect((await entries(sourceId)).find((entry) => entry.id === before.id)).toMatchObject({ document_id: before.document_id, external_id: "auth-001", source_path: "security/login.md" });
      expect(await revisions(before.document_id)).toHaveLength(2);
    } else {
      await expect(services().apply.apply(fixtureCaller(), resync.snapshotId)).rejects.toMatchObject({ code: "IDENTITY_STATE_CHANGED" });
      expect(await entries(sourceId)).toEqual(beforeApply);
      expect(await revisions(before.document_id)).toEqual(beforeRevisions);
      expect(await pool.query("SELECT id,parent_id,position,status FROM knowledge_tree_nodes WHERE source_id=? ORDER BY id", [sourceId])).toEqual(beforeTree);
      expect((await pool.query<{ sync_version: number }[]>("SELECT sync_version FROM knowledge_sources WHERE id=?", [sourceId]))[0].sync_version).toBe(1);
    }
  });

  it("rejects adoption targets that are missing, folders, or owned by a different source", async () => {
    const sourceId = await initial([{ path: "docs/auth.md", text: text(null) }]);
    const before = (await entries(sourceId))[0];
    const folder = (await pool.query<{ id: string }[]>("SELECT id FROM source_entries WHERE source_id=? AND entry_type='FOLDER'", [sourceId]))[0];
    const uow = new MariaDbUnitOfWork(pool);
    for (const [boundSourceId, entryId] of [[sourceId, uuidv7()], [sourceId, folder.id], [uuidv7(), before.id]]) {
      await expect(uow.run((repositories) => adoptSourceExternalIds(repositories, fixtureCaller(), boundSourceId, [{ entryId, externalId: "K1" }]))).rejects.toMatchObject({ code: "IDENTITY_STATE_CHANGED" });
    }
    expect(await entries(sourceId)).toEqual([before]);
  });

  it("rejects real v1 snapshot shapes before attempting v2 integrity hashing", async () => {
    const snapshotId = await readyInitial((await createSourceFixture(pool)).workspaceId);
    const row = (await pool.query<{ plan: unknown }[]>("SELECT plan FROM source_import_snapshots WHERE id=?", [snapshotId]))[0];
    const plan = (typeof row.plan === "string" ? JSON.parse(row.plan) : row.plan) as Record<string, unknown>;
    plan.planVersion = "phase2:v1";
    delete (plan.documents as Record<string, unknown>).adoptExternalId;
    await pool.query("UPDATE source_import_snapshots SET adapter_version='phase2:v1',plan_version='phase2:v1',plan=? WHERE id=?", [JSON.stringify(plan), snapshotId]);
    await expect(services().apply.apply(fixtureCaller(), snapshotId)).rejects.toMatchObject({ code: "IMPORT_PLAN_VERSION_UNSUPPORTED" });
    expect((await pool.query<{ state: string }[]>("SELECT state FROM source_import_snapshots WHERE id=?", [snapshotId]))[0].state).toBe("READY");
  });
});
