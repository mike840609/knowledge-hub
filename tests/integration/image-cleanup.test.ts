import type { Pool } from "mariadb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbPersonalStore } from "@/infrastructure/database/mariadb/repositories/personal-items";
import { KEPT_TEXT } from "@/infrastructure/database/mariadb/repositories/unused-images";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity, type CallerContext } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { ImageLibraryService } from "@/modules/sources/application/image-library-service";
import { ImageStorageService } from "@/modules/sources/application/image-storage-service";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { SourceApplicationService } from "@/modules/sources/application/source-version-guard";
import type { SourceRepositories, SourceUnitOfWork } from "@/modules/sources/ports/unit-of-work";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createDocumentForAnySource, createSourceFixture } from "../fixtures/knowledge";

let pool: Pool;
let uow: MariaDbUnitOfWork;
let images: NoteImageService;
let storage: ImageStorageService;
let hub: HubKnowledgeCommandServiceImpl;
let drafts: MariaDbPersonalStore;

beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  uow = new MariaDbUnitOfWork(pool);
  images = new NoteImageService(uow);
  storage = new ImageStorageService(uow);
  hub = new HubKnowledgeCommandServiceImpl(uow);
  drafts = new MariaDbPersonalStore(pool);
});
afterAll(async () => { await pool.end(); });

type Space = { caller: CallerContext; userId: string; workspaceId: string; sourceId: string };
async function personal(): Promise<Space> {
  const userId = uuidv7();
  const caller = callerFromIdentity({ id: userId, emp_id: "CLEAN-" + userId, name: "Image owner", org_code: "IMG" });
  await uow.run(r => r.users.upsertIdentity(caller.identity));
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(userId);
  return { caller, userId, workspaceId: workspace.id, sourceId: await ensureDefaultHubSource(uow, caller, workspace.id) };
}
// The service stores what the decoder gives it, so bytes that are no image tell one upload from another here.
const picture = (name: string) => async () => ({
  bytes: Buffer.from(`image ${name}`), width: 1200, height: 600, copies: [{ width: 320, height: 160, bytes: Buffer.from(`small ${name}`) }],
});
const sizeOf = (name: string) => `image ${name}`.length + `small ${name}`.length;
const upload = (space: Space, name: string, parentId?: string) =>
  images.upload(space.caller, { workspaceId: space.workspaceId, parentId }, picture(name));
const note = (space: Space, markdown: string, sourceId = space.sourceId, parentId: string | null = null) =>
  hub.createDocument(space.caller, { title: "Note", markdown, metadata: {}, sourceId, parentId });
const revise = (space: Space, { documentId, revisionId }: { documentId: string; revisionId: string }, markdown: string, mode: { saveMode?: "AUTOSAVE" } = {}) =>
  hub.createRevision(space.caller, { documentId, expectedCurrentRevisionId: revisionId, title: "Note", metadata: {}, markdown, ...mode });
const unusedSince = (ids: string | string[], days: number) =>
  pool.query("UPDATE knowledge_assets SET last_used_at = NOW(6) - INTERVAL ? HOUR WHERE id IN (?)", [Math.round(days * 24), ids]);
/** An upload nothing has used for a long time. */
async function idle(space: Space, name: string) {
  const image = await upload(space, name);
  await unusedSince(image.id, 90);
  return image;
}
const offered = async (space: Space, keep: string[] = []) => (await storage.findUnused(space.caller, space.workspaceId, keep)).images.map(({ id }) => id);
const remove = (space: Space, ids: string[], keep: string[] = []) => storage.deleteUnused(space.caller, space.workspaceId, ids, keep);
const rows = async (id: string) => (await pool.query<{ n: number }[]>(
  `SELECT (SELECT COUNT(*) FROM knowledge_assets WHERE id = ?) + (SELECT COUNT(*) FROM knowledge_asset_blobs WHERE asset_id = ?)
        + (SELECT COUNT(*) FROM knowledge_asset_copies WHERE asset_id = ?) AS n`, [id, id, id]))[0].n;

describe("what is offered", () => {
  it("offers the uploads nobody uses, those unused the longest first, and deletes the ones chosen with their copies", async () => {
    const space = await personal();
    const { source, folderId } = await createSourceFixture(pool, { owner: space.caller.identity });
    const [recent, old, older, elsewhere] = [await upload(space, "recent"), await upload(space, "old"), await upload(space, "older"), await upload(space, "elsewhere", folderId)];
    for (const [image, days] of [[recent, 30.5], [old, 31.5], [older, 400], [elsewhere, 60]] as const) await unusedSince(image.id, days);

    const found = await storage.findUnused(space.caller, space.workspaceId, []);
    expect(found).toEqual({
      images: [older, elsewhere, old].map(({ id }, i) => ({ id, width: 1200, height: 600, bytes: sizeOf(["older", "elsewhere", "old"][i]), uploadedAt: expect.any(Date) })),
      kept: 0, more: false,
    });

    // One is left out, one lies in another Source, one was used too recently.
    expect(await remove(space, [older.id, elsewhere.id, recent.id])).toEqual({ deleted: [older.id, elsewhere.id], bytes: sizeOf("older") + sizeOf("elsewhere") });
    for (const id of [older.id, elsewhere.id]) expect(await rows(id)).toBe(0);
    for (const id of [recent.id, old.id]) expect(await rows(id)).toBe(3);
    expect(await uow.read(r => r.assets.listBySourceId(source.id))).toHaveLength(0);
    await expect(images.read(space.caller, older.id)).rejects.toMatchObject({ code: "ASSET_NOT_FOUND" });

    const [event, ...more] = (await uow.read(r => r.auditEvents.listByWorkspace(space.workspaceId))).filter(({ eventType }) => eventType === "IMAGES_DELETED");
    expect(more).toHaveLength(0);
    expect(event).toMatchObject({ actorUserId: space.userId, payload: { assetIds: [older.id, elsewhere.id], bytes: sizeOf("older") + sizeOf("elsewhere") } });
  });

  it("touches no one else's image, no synced file and nothing in another space", async () => {
    const space = await personal();
    const other = await personal();
    const foreign = await idle(other, "foreign");
    // An upload of another person in this space, as a shared workspace of an earlier release could hold.
    const guest = await idle(space, "guest");
    await pool.query("UPDATE knowledge_assets SET uploaded_by = ? WHERE id = ?", [other.userId, guest.id]);
    const synced = await createSourceFixture(pool, { owner: space.caller.identity, managed: true });
    const tracked = uuidv7();
    await uow.run(r => r.assets.insert({
      id: tracked, sourceId: synced.source.id, sourcePath: "docs/a.webp", contentHash: null, mimeType: "image/webp", metadata: {}, createdAt: new Date(),
    }));
    await unusedSince(tracked, 90);
    expect(await offered(space)).toEqual([]);
    expect(await remove(space, [foreign.id, guest.id, tracked, uuidv7()])).toEqual({ deleted: [], bytes: 0 });
    for (const [id, kept] of [[foreign.id, 3], [guest.id, 3], [tracked, 1]] as const) expect(await rows(id)).toBe(kept);

    for (const refused of [() => storage.findUnused(other.caller, space.workspaceId, []), () => storage.deleteUnused(other.caller, space.workspaceId, [guest.id], [])]) {
      await expect(refused()).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
    }
    await pool.query("UPDATE workspaces SET lifecycle_state = 'ARCHIVED' WHERE id = ?", [other.workspaceId]);
    await expect(storage.findUnused(other.caller, other.workspaceId, [])).rejects.toMatchObject({ code: "WORKSPACE_ARCHIVED" });
    await expect(remove(other, [foreign.id])).rejects.toMatchObject({ code: "WORKSPACE_ARCHIVED" });
    expect(await rows(foreign.id)).toBe(3);
  });

  it("finds what lies behind more images than one preview holds, and says when there is more", async () => {
    const space = await personal();
    const model = await idle(space, "model");
    const ids = Array.from({ length: 205 }, uuidv7);
    await Promise.all(ids.map((id, i) => pool.query(
      `INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, content_hash, metadata, created_at, updated_at, uploaded_by, last_used_at)
       SELECT ?, source_id, ?, SHA2(?, 256), mime_type, content_hash, metadata, created_at, updated_at, uploaded_by, NOW(6) - INTERVAL 200 DAY - INTERVAL ? MINUTE
       FROM knowledge_assets WHERE id = ?`, [id, `uploads/${id}`, `uploads/${id}`, 1000 - i, model.id])));
    const first = await storage.findUnused(space.caller, space.workspaceId, []);
    expect([first.images.map(({ id }) => id), first.more, first.kept]).toEqual([ids.slice(0, 200), true, 0]);
    // All of the first page is mentioned, by a text or by this browser: look further instead of showing nothing.
    await note(space, ids.slice(0, 150).map(id => `[file](/api/assets/${id})`).join("\n"));
    const second = await storage.findUnused(space.caller, space.workspaceId, ids.slice(150, 200));
    expect([second.images.map(({ id }) => id), second.more, second.kept]).toEqual([[...ids.slice(200), model.id], false, 200]);
  });
});

describe("what keeps an image", () => {
  const signs: Record<string, (space: Space, image: { id: string; url: string }, name: string) => Promise<unknown>> = {
    "uploading it again": (space, _image, name) => upload(space, name),
    "choosing it in the library": (space, { id }) => new ImageLibraryService(uow).reuse(space.caller, { workspaceId: space.workspaceId }, [id]),
    "a document showing it": (space, { id }) => images.read(space.caller, id),
    "a document showing a smaller copy of it": (space, { id }) => images.read(space.caller, id, 320),
    "a version that has been thinned out of the history since": async (space, { url }) => {
      const first = await note(space, "Empty");
      const second = await revise(space, first, `![Image](${url})`, { saveMode: "AUTOSAVE" });
      await revise(space, { ...first, ...second }, "Empty again", { saveMode: "AUTOSAVE" });
      expect(await pool.query("SELECT 1 FROM knowledge_revisions WHERE id = ?", [second.revisionId])).toHaveLength(0);
    },
  };
  it.each(Object.entries(signs))("is used again by %s", async (name, use) => {
    const space = await personal();
    const image = await idle(space, name);
    expect(await offered(space)).toEqual([image.id]);
    await use(space, image, name);
    expect(await offered(space)).toEqual([]);
    expect(await remove(space, [image.id])).toEqual({ deleted: [], bytes: 0 });
    expect(await rows(image.id)).toBe(3);
  });

  it("is not used by a look at the library or at what is unused", async () => {
    const space = await personal();
    const library = new ImageLibraryService(uow);
    const image = await idle(space, "looked at");
    await library.list(space.caller, space.workspaceId);
    await library.thumbnail(space.caller, space.workspaceId, image.id);
    await offered(space);
    expect(await offered(space)).toEqual([image.id]);
  });

  // Written with a character reference, the address is an image for the reader but no text that holds the id: only the reference protects it.
  const references: Record<string, (space: Space, markdown: string) => Promise<unknown>> = {
    "a current version": (space, markdown) => note(space, markdown),
    "an old version": async (space, markdown) => revise(space, await note(space, markdown), "Without it"),
    "an archived document": async (space, markdown) => hub.archiveDocument(space.caller, (await note(space, markdown)).documentId),
    "a document of an archived Source": async (space, markdown) => {
      await note(space, markdown);
      await new SourceApplicationService(uow).archiveSource(space.caller, space.sourceId);
    },
  };
  it.each(Object.entries(references))("is kept by the reference of %s", async (name, refer) => {
    const space = await personal();
    const image = await upload(space, name);
    await refer(space, `![Image](${image.url.replaceAll("-", "&#45;")})`);
    await unusedSince(image.id, 90);
    expect(await pool.query("SELECT 1 FROM knowledge_revision_assets WHERE asset_id = ?", [image.id])).not.toHaveLength(0);
    expect(await offered(space)).toEqual([]);
    expect(await remove(space, [image.id])).toEqual({ deleted: [], bytes: 0 });
    expect(await rows(image.id)).toBe(3);
  });

  const reviewed = async (space: Space, anchor: string, body: string) => {
    const { documentId, revisionId } = await note(space, "Reviewed");
    const threadId = uuidv7();
    await pool.query(
      `INSERT INTO document_review_threads (id, document_id, created_revision_id, created_by, creation_idempotency_key, creation_request_hash, anchor_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'key', ?, ?, NOW(6), NOW(6))`, [threadId, documentId, revisionId, space.userId, "0".repeat(64), anchor]);
    await pool.query("INSERT INTO document_review_comments (id, thread_id, author_user_id, body, created_at, idempotency_key, request_hash) VALUES (?, ?, ?, ?, NOW(6), 'key', ?)",
      [uuidv7(), threadId, space.userId, body, "0".repeat(64)]);
  };
  const previewed = async (space: Space, column: "raw_markdown" | "markdown" | "metadata", value: string) => {
    const snapshotId = uuidv7();
    await pool.query(
      `INSERT INTO source_import_snapshots (id, workspace_id, created_by, root_name, proposed_source_name, adapter_type, adapter_version, plan_version, state, manifest_hash, created_at, expires_at)
       VALUES (?, ?, ?, 'docs', 'docs', 'GENERIC_MARKDOWN_FOLDER', 'phase2:v2', 'phase2:v2', 'BUILDING', ?, NOW(6), NOW(6) + INTERVAL 1 DAY)`,
      [snapshotId, space.workspaceId, space.userId, "0".repeat(64)]);
    await pool.query(
      `INSERT INTO source_import_snapshot_entries (id, snapshot_id, upload_key, client_relative_path, entry_type, upload_status, declared_size, diagnostics, ${column})
       VALUES (?, ?, 'a.md', 'a.md', 'DOCUMENT', 'RECEIVED', 1, '[]', ?)`, [uuidv7(), snapshotId, value]);
  };
  const mentions: Record<string, (space: Space, text: string) => Promise<unknown>> = {
    "a plain link": (space, text) => note(space, `Before\n\n[the file](${text}) after`),
    "code": (space, text) => note(space, `\`\`\`\n${text}\n\`\`\``),
    "an old version's link": async (space, text) => revise(space, await note(space, `[the file](${text})`), "Without it"),
    "a document's metadata": (space, text) => hub.createDocument(space.caller, { title: "Note", markdown: "Text", metadata: { cover: { file: text } }, sourceId: space.sourceId, parentId: null }),
    "a document in another Source": async (space, text) => {
      const { source, folderId } = await createSourceFixture(pool, { owner: space.caller.identity });
      await note(space, `![Image](${text})`, source.id, folderId);
    },
    "a synced document": async (space, text) => {
      const { source, folderId } = await createSourceFixture(pool, { owner: space.caller.identity, managed: true });
      await createDocumentForAnySource(pool, source.id, folderId, space.caller.identity, `![Image](${text})`);
    },
    "another person's document": async (_space, text) => note(await personal(), `![Image](${text})`),
    "the draft of a new document": (space, text) => drafts.put(space.userId, space.workspaceId, "draft:new", { title: "", markdown: `![](${text})` }, 0),
    "another person's draft": async (_space, text) => {
      const other = await personal();
      await drafts.put(other.userId, other.workspaceId, `draft:${uuidv7()}`, { title: "", markdown: text }, 0);
    },
    "a folder preview's file": (space, text) => previewed(space, "raw_markdown", text),
    "a folder preview's text": (space, text) => previewed(space, "markdown", text),
    "a folder preview's metadata": (space, text) => previewed(space, "metadata", JSON.stringify({ cover: text })),
    "a comment": (space, text) => reviewed(space, "{}", `Like ${text}`),
    "the passage a comment quotes": (space, text) => reviewed(space, JSON.stringify({ exact: text }), "This"),
    "a task result": async (space, text) => {
      const [bindingId, resultId] = [uuidv7(), uuidv7()];
      await pool.query("INSERT INTO task_export_bindings (id, owner_user_id, workspace_id, label) VALUES (?, ?, ?, 'Agent')", [bindingId, space.userId, space.workspaceId]);
      await pool.query("INSERT INTO task_results (id, binding_id, task_id) VALUES (?, ?, 'task')", [resultId, bindingId]);
      await pool.query("INSERT INTO task_result_revisions (id, task_result_id, revision_no, artifact_json, content_hash) VALUES (?, ?, 1, ?, ?)",
        [uuidv7(), resultId, JSON.stringify({ completedAt: "2026-11-04T10:00:00Z", summary: text }), "0".repeat(64)]);
    },
    "a feedback report": (space, text) => pool.query(
      "INSERT INTO feedback_reports (id, user_id, emp_id, user_name, category, description, page_path, created_at) VALUES (?, ?, 'E', 'N', 'Other', ?, '/', NOW(6))", [uuidv7(), space.userId, `Missing: ${text}`]),
  };
  it.each(Object.entries(mentions))("is kept by %s that holds its id", async (name, mention) => {
    const space = await personal();
    const [mentioned, unused] = [await upload(space, `${name} 1`), await upload(space, `${name} 2`)];
    await mention(space, `https://hub.example/api/assets/${mentioned.id.toUpperCase()}?w=320`);
    await unusedSince([mentioned.id, unused.id], 90);
    expect(await storage.findUnused(space.caller, space.workspaceId, [])).toMatchObject({ images: [{ id: unused.id }], kept: 1 });
    expect((await remove(space, [mentioned.id, unused.id])).deleted).toEqual([unused.id]);
    expect([await rows(mentioned.id), await rows(unused.id)]).toEqual([3, 0]);
  });

  it("is kept by a draft in this browser", async () => {
    const space = await personal();
    const [mentioned, unused] = [await idle(space, "1"), await idle(space, "2")];
    const keep = [uuidv7(), mentioned.id.toUpperCase(), "not an id"];
    expect(await storage.findUnused(space.caller, space.workspaceId, keep)).toMatchObject({ images: [{ id: unused.id }], kept: 1 });
    expect((await remove(space, [mentioned.id, unused.id], keep)).deleted).toEqual([unused.id]);
    expect(await rows(mentioned.id)).toBe(3);
  });

  it("finds each of many ids in one text, and in the last of several", async () => {
    const space = await personal();
    const all: { id: string; url: string }[] = [];
    for (let i = 0; i < 12; i++) all.push(await idle(space, `many ${i}`));
    const url = (i: number) => `[${i}](${all[i].url})`;
    await note(space, `${"Long text 文字 ".repeat(5000)}${[3, 0, 7, 3, 5].map(url).join(" and ")}`);
    await note(space, [5, 9, 3].map(url).join("\n"));
    for (let i = 0; i < 2; i++) await drafts.put(space.userId, space.workspaceId, `draft:${uuidv7()}`, { title: "", markdown: url(10 + i) + url(7) }, 0);
    expect((await offered(space)).sort()).toEqual([1, 2, 4, 6, 8].map(i => all[i].id).sort());
    expect((await remove(space, all.map(({ id }) => id))).deleted.sort()).toEqual([1, 2, 4, 6, 8].map(i => all[i].id).sort());
  });

  it("searches a long text of addresses that look alike as fast as any other", async () => {
    const space = await personal();
    // Uploads of one day begin alike. Comparing each of them at each place took 9 s for this text.
    const ids = Array.from({ length: 500 }, () => uuidv7());
    const alike = `![a](/api/assets/${ids[0].slice(0, 13)}-7000-8000-000000000000) `;
    await note(space, `${alike.repeat(50_000)} ${ids[250].toUpperCase()}`);
    expect(await uow.read(r => r.unusedImages.mentioned(ids, 3))).toEqual(new Set([ids[250]]));
  });

  it("keeps everything when the text cannot be searched in time", async () => {
    const space = await personal();
    const image = await idle(space, "slow");
    const { documentId } = await note(space, "Long");
    for (let i = 2; i < 6; i++) {
      await pool.query(
        `INSERT INTO knowledge_revisions (id, document_id, revision_no, title, markdown, metadata, content_hash, created_by)
         VALUES (?, ?, ?, 'Long', REPEAT('0192f3a4-5b6c 文字', 200000), '{}', ?, ?)`, [uuidv7(), documentId, i, "0".repeat(64), space.userId]);
    }
    for (const seconds of [0.002, 0, -1]) {
      const hurried = new ImageStorageService(uow, { preview: seconds, deletion: seconds });
      await expect(hurried.findUnused(space.caller, space.workspaceId, []), String(seconds)).rejects.toMatchObject({ code: "IMAGE_CHECK_TIMEOUT" });
      await expect(hurried.deleteUnused(space.caller, space.workspaceId, [image.id], []), String(seconds)).rejects.toMatchObject({ code: "IMAGE_CHECK_TIMEOUT" });
    }
    expect(await rows(image.id)).toBe(3);
    expect(await offered(space)).toEqual([image.id]);
  });

  it("refuses a list that is empty, too long or holds something else", async () => {
    const space = await personal();
    for (const ids of [[], Array.from({ length: 101 }, uuidv7), ["x"]]) {
      await expect(remove(space, ids)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    }
  });
});

describe("a save and a deletion at the same moment", () => {
  /** A unit of work whose writing transactions wait before they commit, until they are let go. */
  function held() {
    let arrive!: () => void, release!: () => void;
    const beforeCommit = new Promise<void>(resolve => { arrive = resolve; });
    const released = new Promise<void>(resolve => { release = resolve; });
    const slow: SourceUnitOfWork = {
      run: (work, options) => uow.run(async r => {
        const result = await work(r);
        if (!options?.readOnlySnapshot) { arrive(); await released; }
        return result;
      }, options),
      read: uow.read.bind(uow),
      runWithCreatorQuotaLock: uow.runWithCreatorQuotaLock.bind(uow),
    };
    return { slow, beforeCommit, release };
  }
  const waits = async (work: Promise<unknown>) =>
    expect(await Promise.race([work.then(() => "done", error => error), new Promise(resolve => setTimeout(resolve, 250, "waiting"))])).toBe("waiting");

  const saves: Record<string, (space: Space) => Promise<{ sourceId: string; parentId: string | null; text: (url: string) => string }>> = {
    "shows it": async space => ({ sourceId: space.sourceId, parentId: null, text: url => `![Image](${url})` }),
    "links to it from another Source": async space => {
      const { source, folderId } = await createSourceFixture(pool, { owner: space.caller.identity });
      return { sourceId: source.id, parentId: folderId, text: url => `[Image](${url})` };
    },
  };
  for (const [name, prepare] of Object.entries(saves)) {
    it(`keeps the image when a save that ${name} came first`, async () => {
      const space = await personal();
      const { sourceId, parentId, text } = await prepare(space);
      const image = await idle(space, name);
      const first = await note(space, "Before", sourceId, parentId);
      const saving = held();
      // Take back the mark the save sets, so that what it wrote has to protect the image.
      const unmarked = (r: SourceRepositories) => (r.ownImages as unknown as { connection: Pool }).connection
        .query("UPDATE knowledge_assets SET last_used_at = NOW(6) - INTERVAL 90 DAY WHERE id = ?", [image.id]);
      const save = new HubKnowledgeCommandServiceImpl({
        ...saving.slow, run: (work, options) => saving.slow.run(async r => { const saved = await work(r); await unmarked(r); return saved; }, options),
      }).createRevision(space.caller, { ...first, expectedCurrentRevisionId: first.revisionId, title: "Note", metadata: {}, markdown: text(image.url) });
      await saving.beforeCommit;
      const deletion = remove(space, [image.id]);
      await waits(deletion);
      saving.release();
      await save;
      expect(await deletion).toEqual({ deleted: [], bytes: 0 });
      expect(Buffer.from(await images.read(space.caller, image.id)).toString()).toBe(`image ${name}`);
    });

    it(`deletes the image when it came before a save that ${name}, which then refers to nothing`, async () => {
      const space = await personal();
      const { sourceId, parentId, text } = await prepare(space);
      const image = await idle(space, name);
      const first = await note(space, "Before", sourceId, parentId);
      const deleting = held();
      const deletion = new ImageStorageService(deleting.slow).deleteUnused(space.caller, space.workspaceId, [image.id], []);
      await deleting.beforeCommit;
      const save = revise(space, first, text(image.url));
      await waits(save);
      deleting.release();
      expect((await deletion).deleted).toEqual([image.id]);
      const { revisionId } = await save;
      expect(await pool.query("SELECT 1 FROM knowledge_revision_assets WHERE revision_id = ?", [revisionId])).toHaveLength(0);
      expect(await rows(image.id)).toBe(0);
    });
  }

  it("stores a file again that is uploaded while its image is being deleted", async () => {
    const space = await personal();
    const image = await idle(space, "same");
    const deleting = held();
    const deletion = new ImageStorageService(deleting.slow).deleteUnused(space.caller, space.workspaceId, [image.id], []);
    await deleting.beforeCommit;
    const again = upload(space, "same");
    await waits(again);
    deleting.release();
    await deletion;
    const { id } = await again;
    expect(id).not.toBe(image.id);
    expect([await rows(image.id), await rows(id)]).toEqual([0, 3]);
  });

  it("shows an image that is being deleted without waiting", async () => {
    const space = await personal();
    const image = await idle(space, "shown");
    const deleting = held();
    const deletion = new ImageStorageService(deleting.slow).deleteUnused(space.caller, space.workspaceId, [image.id], []);
    await deleting.beforeCommit;
    expect(Buffer.from(await images.read(space.caller, image.id)).toString()).toBe("image shown");
    deleting.release();
    await deletion;
  });

  it.each(["new", "changed"])("waits for a %s draft that is being written, and makes one written later wait", async kind => {
    const space = await personal();
    const key = `draft:${uuidv7()}`;
    const [first, second] = [await idle(space, "1"), await idle(space, "2")];
    const draft = (url: string) => ({ title: "", markdown: `![](${url})` });
    if (kind === "changed") await drafts.put(space.userId, space.workspaceId, key, { title: "", markdown: "" }, 0);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await new MariaDbPersonalStore(connection as unknown as Pool).put(space.userId, space.workspaceId, key, draft(first.url), kind === "new" ? 0 : 1);
      const deletion = remove(space, [first.id]);
      await waits(deletion);
      await connection.commit();
      expect((await deletion).deleted).toEqual([]);
    } finally { connection.release(); }

    const deleting = held();
    const deletion = new ImageStorageService(deleting.slow).deleteUnused(space.caller, space.workspaceId, [second.id], []);
    await deleting.beforeCommit;
    const later = kind === "new"
      ? drafts.put(space.userId, space.workspaceId, "draft:new", draft(second.url), 0)
      : drafts.put(space.userId, space.workspaceId, key, draft(second.url), 2);
    await waits(later);
    deleting.release();
    expect((await deletion).deleted).toEqual([second.id]);
    expect(await later).toBe(true);
  });

  it("meets no draft that waits for it while it waits for the draft", async () => {
    const space = await personal();
    const image = await idle(space, "between");
    // A new draft holds its own row and then waits for the Workspace's. It is written between the two locks that could cross.
    let written: Promise<boolean> | undefined;
    const between = async () => {
      if (written) return;
      written = drafts.put(space.userId, space.workspaceId, "draft:new", { title: "", markdown: image.url }, 0);
      await Promise.race([written, new Promise(resolve => setTimeout(resolve, 100))]);
    };
    const crossing: SourceUnitOfWork = {
      run: (work, options) => uow.run(r => {
        const lockDrafts = r.unusedImages.lockDrafts.bind(r.unusedImages), lockById = r.workspaces.lockById.bind(r.workspaces);
        r.unusedImages.lockDrafts = async owner => { await lockDrafts(owner); await between(); };
        r.workspaces.lockById = async id => { const workspace = await lockById(id); await between(); return workspace; };
        return work(r);
      }, options),
      read: uow.read.bind(uow),
      runWithCreatorQuotaLock: uow.runWithCreatorQuotaLock.bind(uow),
    };
    expect((await new ImageStorageService(crossing).deleteUnused(space.caller, space.workspaceId, [image.id], [])).deleted).toEqual([]);
    expect(await written).toBe(true);
  });

  it("waits for whoever is writing into the image's Source", async () => {
    const space = await personal();
    const image = await idle(space, "source");
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query("SELECT id FROM knowledge_sources WHERE id = ? FOR UPDATE", [space.sourceId]);
      const deletion = remove(space, [image.id]);
      await waits(deletion);
      await connection.commit();
      expect((await deletion).deleted).toEqual([image.id]);
    } finally { connection.release(); }
  });

  it("deletes once when two deletions meet", async () => {
    const space = await personal();
    const ids = [(await idle(space, "1")).id, (await idle(space, "2")).id];
    const both = await Promise.all([remove(space, ids), remove(space, [...ids].reverse())]);
    expect(both.flatMap(({ deleted }) => deleted).sort()).toEqual([...ids].sort());
  });
});

/** Every other column long enough for an id, and why no image can be used from there. */
const NOT_SEARCHED: Record<string, string[]> = {
  "names, titles, labels and paths, which are not Markdown": [
    "document_share_links.label", "feedback_reports.emp_id", "feedback_reports.page_path", "feedback_reports.user_name", "knowledge_assets.mime_type",
    "knowledge_assets.source_path", "knowledge_revisions.title", "knowledge_revisions.version_name", "knowledge_sources.excluded_paths", "knowledge_sources.name",
    "knowledge_tree_nodes.name", "saved_document_shares.saved_shared_by_name", "saved_document_shares.saved_title", "schema_migrations.name",
    "source_entries.external_id", "source_entries.source_path", "source_import_snapshot_entries.client_relative_path", "source_import_snapshot_entries.external_id",
    "source_import_snapshot_entries.mime_type", "source_import_snapshot_entries.resolved_title", "source_import_snapshot_entries.source_path",
    "source_import_snapshot_entries.upload_key", "source_import_snapshots.adapter_type", "source_import_snapshots.proposed_source_name", "source_import_snapshots.root_name",
    "sync_run_changes.labels", "sync_run_changes.previous_path", "sync_run_changes.source_path", "sync_run_changes.title", "task_export_bindings.label",
    "users.account", "users.emp_id", "users.name", "users.name_en", "users.org_code", "workspaces.name",
  ],
  "a reason a moderator or an operator wrote, or a message, a plan and counts of a job": [
    "document_review_comments.hidden_reason", "document_review_threads.hidden_reason", "schema_migrations.error_message", "source_import_snapshot_entries.diagnostics",
    "source_import_snapshot_entries.preview_change", "source_import_snapshots.import_scope", "source_import_snapshots.plan", "source_import_snapshots.summary",
    "sync_run_changes.diagnostics", "sync_runs.summary", "workspace_audit_events.event_type", "workspace_audit_events.payload", "workspace_audit_events.target_type",
  ],
  "keys and hashes": [
    "document_review_comments.idempotency_key", "document_review_comments.request_hash", "document_review_threads.creation_idempotency_key",
    "document_review_threads.creation_request_hash", "external_identity_links.provider", "external_identity_links.subject_bytes", "knowledge_assets.content_hash",
    "knowledge_assets.source_path_hash", "knowledge_revisions.content_hash", "personal_items.item_key", "schema_migrations.checksum", "source_entries.content_hash",
    "source_import_snapshot_entries.asset_content_hash", "source_import_snapshot_entries.reconciliation_fingerprint", "source_import_snapshot_entries.revision_content_hash",
    "source_import_snapshot_entries.source_file_hash", "source_import_snapshot_entries.source_path_hash", "source_import_snapshots.manifest_hash",
    "source_import_snapshots.plan_hash", "source_import_snapshots.snapshot_hash", "task_result_revisions.content_hash", "task_results.task_id",
    "workspace_group_mappings.external_group_id",
  ],
  "made from a column that is searched": [
    "knowledge_document_links.display_text", "knowledge_document_links.target_fragment", "knowledge_document_links.target_text",
    "task_result_references.locator", "task_result_search.search_body", "task_result_search.summary", "task_result_search.title",
  ],
  "the image itself": ["knowledge_asset_blobs.data", "knowledge_asset_copies.data", "knowledge_assets.metadata"],
};
it("knows every column that could hold an image's id, so that a new one has to be placed", async () => {
  const columns = await pool.query<{ name: string }[]>(
    `SELECT CONCAT(table_name, '.', column_name) AS name FROM information_schema.columns
     WHERE table_schema = DATABASE() AND character_maximum_length >= 36 ORDER BY name`);
  const searched = KEPT_TEXT.flatMap(({ table, columns: names }) => names.map(column => `${table}.${column}`));
  expect(columns.map(({ name }) => name).sort()).toEqual([...searched, ...Object.values(NOT_SEARCHED).flat()].sort());
});
