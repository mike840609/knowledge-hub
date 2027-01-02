import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity, type CallerContext } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { ImageLibraryService } from "@/modules/sources/application/image-library-service";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createSourceFixture } from "../fixtures/knowledge";

let pool: Pool;
let uow: MariaDbUnitOfWork;
let images: NoteImageService;
let library: ImageLibraryService;
let hub: HubKnowledgeCommandServiceImpl;

beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  uow = new MariaDbUnitOfWork(pool);
  images = new NoteImageService(uow);
  library = new ImageLibraryService(uow);
  hub = new HubKnowledgeCommandServiceImpl(uow);
});
afterAll(async () => { await pool.end(); });

async function personal() {
  const id = uuidv7();
  const caller = callerFromIdentity({ id, emp_id: "LIB-" + id, name: "Image owner", org_code: "IMG" });
  await uow.run(r => r.users.upsertIdentity(caller.identity));
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(id);
  return { caller, workspaceId: workspace.id };
}
// The service stores what the decoder gives it, so bytes that are no image tell one upload from another here.
const picture = (name: string, { copies = true } = {}) => async () => ({
  bytes: Buffer.from(`image ${name}`), width: 1200, height: 600,
  copies: copies ? [{ width: 320, height: 160, bytes: Buffer.from(`small ${name}`) }] : [],
});
const text = (bytes: Uint8Array) => Buffer.from(bytes).toString();
const note = (caller: CallerContext, sourceId: string, markdown: string, parentId: string | null = null) =>
  hub.createDocument(caller, { title: "Note", markdown, metadata: {}, sourceId, parentId });
/** Uploads follow one another faster than the clock of a busy machine: give each its own hour. */
const uploadedAt = (id: string, hour: number) => pool.query("UPDATE knowledge_assets SET created_at = TIMESTAMPADD(HOUR, ?, '2026-12-01') WHERE id = ?", [hour, id]);
const lastUse = async (id: string) => (await pool.query<{ last_used_at: Date }[]>("SELECT last_used_at FROM knowledge_assets WHERE id = ?", [id]))[0].last_used_at;
const unusedSince = (id: string, days: number) => pool.query("UPDATE knowledge_assets SET last_used_at = NOW(6) - INTERVAL ? DAY WHERE id = ?", [days, id]);

it("lists the caller's own uploads in this workspace, newest first, each once, in pages", async () => {
  const { caller, workspaceId } = await personal();
  const { folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const ids: string[] = [];
  for (let i = 0; i < 27; i++) {
    ids.push((await images.upload(caller, { workspaceId }, picture(`${workspaceId} ${i}`))).id);
    await uploadedAt(ids[i], i);
  }
  // The same image in a second source: its newest upload stands for both.
  const again = await images.upload(caller, { workspaceId, parentId: folderId }, picture(`${workspaceId} 3`));
  await uploadedAt(again.id, 40);

  // Another person's, and a synced folder's file, which nobody uploaded.
  const other = await personal();
  await images.upload(other.caller, { workspaceId: other.workspaceId }, picture("other"));
  const synced = await createSourceFixture(pool, { owner: caller.identity, managed: true });
  await uow.run(r => r.assets.insert({
    id: uuidv7(), sourceId: synced.source.id, sourcePath: "docs/a.webp", contentHash: null, mimeType: "image/webp", metadata: {}, createdAt: new Date("2026-12-30"),
  }));

  const first = await library.list(caller, workspaceId);
  const expected = [again.id, ...ids.filter((_, i) => i !== 3).reverse()];
  expect(first.images.map(image => image.id)).toEqual(expected.slice(0, 24));
  expect(first.images[0]).toEqual({ id: again.id, description: "Image", width: 1200, height: 600, uploadedAt: new Date("2026-12-02T16:00:00Z") });
  const second = await library.list(caller, workspaceId, first.next!);
  expect(second.images.map(image => image.id)).toEqual(expected.slice(24));
  expect(second.next).toBeNull();

  // The place is kept even where the last image of a page has gone since.
  await pool.query("DELETE FROM knowledge_assets WHERE id = ?", [expected[23]]);
  expect((await library.list(caller, workspaceId, first.next!)).images).toHaveLength(3);
  for (const cursor of ["", "x", `${first.next}x`, `2026-12-01~${ids[0]}`, "0000-00-00 00:00:00.000000~" + "0".repeat(36)]) {
    await expect(library.list(caller, workspaceId, cursor)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  }
});

it("describes an image as the newest saved version that shows it does, in words that are safe in Markdown", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const upload = async (name: string) => images.upload(caller, { workspaceId }, picture(`${workspaceId} ${name}`));
  const [shown, draft, linked, hostile] = [await upload("shown"), await upload("draft"), await upload("linked"), await upload("hostile")];
  const { documentId, revisionId } = await note(caller, sourceId, `![First name](${shown.url})`);
  const before = "Words 文字 ".repeat(3000);
  await hub.createRevision(caller, {
    documentId, expectedCurrentRevisionId: revisionId, title: "Note", metadata: {},
    markdown: `${before}\n\n\`![Example](${linked.url})\` [${linked.url}](${linked.url}) ![Release flow, 2nd draft (R&D)](${shown.url} "Title")`,
  });
  await note(caller, sourceId, `![a \\] b \\[\\[c\\]\\](/x) \`d\` \\| <e>\nf](${hostile.url})`);
  const described = Object.fromEntries((await library.list(caller, workspaceId)).images.map(({ id, description }) => [id, description]));
  expect(described).toEqual({
    [shown.id]: "Release flow, 2nd draft (R&D)", [draft.id]: "Image", [linked.id]: "Image", [hostile.id]: "a b c (/x) d e f",
  });
});

it("shows a thumbnail of the caller's own uploads only, and does not take it for use", async () => {
  const { caller, workspaceId } = await personal();
  const other = await personal();
  const own = await images.upload(caller, { workspaceId }, picture("own"));
  const before = await images.upload(caller, { workspaceId }, picture("uploaded before copies", { copies: false }));
  const foreign = await images.upload(other.caller, { workspaceId: other.workspaceId }, picture("foreign"));
  await unusedSince(own.id, 90);
  const since = await lastUse(own.id);
  expect(text(await library.thumbnail(caller, workspaceId, own.id))).toBe("small own");
  expect(text(await library.thumbnail(caller, workspaceId, before.id))).toBe("image uploaded before copies");
  expect(await lastUse(own.id)).toEqual(since);
  for (const id of [foreign.id, uuidv7(), "x"]) await expect(library.thumbnail(caller, workspaceId, id)).rejects.toMatchObject({ code: "ASSET_NOT_FOUND" });
  await expect(library.thumbnail(other.caller, workspaceId, own.id)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  await expect(library.list(other.caller, workspaceId)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
});

it("answers an image of the destination's source as it is, and copies one from elsewhere once", async () => {
  const { caller, workspaceId } = await personal();
  const { source, folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const notes = await ensureDefaultHubSource(uow, caller, workspaceId);
  const here = await images.upload(caller, { workspaceId, parentId: folderId }, picture("here"));
  const there = await images.upload(caller, { workspaceId }, picture("there"));
  const both = await images.upload(caller, { workspaceId }, picture("both"));
  const bothHere = await images.upload(caller, { workspaceId, parentId: folderId }, picture("both"));
  for (const { id } of [here, there, both, bothHere]) await unusedSince(id, 90);
  const { documentId, revisionId } = await note(caller, source.id, "Empty", folderId);

  const { urls } = await library.reuse(caller, { workspaceId, documentId }, [there.id, here.id, both.id]);
  expect(urls.slice(1)).toEqual([here.url, bothHere.url]);
  const copy = urls[0].slice("/api/assets/".length);
  expect(copy).not.toBe(there.id);
  expect(text(await images.read(caller, copy))).toBe("image there");
  expect(text(await images.read(caller, copy, 320))).toBe("small there");
  for (const id of [copy, here.id, bothHere.id]) expect(Date.now() - (await lastUse(id)).getTime(), id).toBeLessThan(60_000);
  // The originals elsewhere were looked at, not used.
  for (const id of [there.id, both.id]) expect(Date.now() - (await lastUse(id)).getTime()).toBeGreaterThan(89 * 86_400_000);

  // What was answered can be saved there, and a second time finds the same copy.
  await hub.createRevision(caller, { documentId, expectedCurrentRevisionId: revisionId, title: "Note", metadata: {}, markdown: urls.map(url => `![Image](${url})`).join("") });
  expect((await library.reuse(caller, { workspaceId, parentId: folderId }, [there.id])).urls).toEqual([urls[0]]);
  expect((await uow.read(r => r.assets.listBySourceId(source.id))).map(({ id }) => id).sort()).toEqual([here.id, bothHere.id, copy].sort());
  // Without a document or folder the destination is the source a new note goes to.
  expect((await library.reuse(caller, { workspaceId }, [there.id])).urls).toEqual([there.url]);
  expect((await uow.read(r => r.assets.listBySourceId(notes)))).toHaveLength(2);
});

it("reuses all of the chosen images or none, and only where the caller may write", async () => {
  const { caller, workspaceId } = await personal();
  const { source, folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const other = await personal();
  const own = await images.upload(caller, { workspaceId }, picture("own"));
  const foreign = await images.upload(other.caller, { workspaceId: other.workspaceId }, picture("foreign"));
  const target = { workspaceId, parentId: folderId };
  for (const missing of [foreign.id, uuidv7()]) {
    await expect(library.reuse(caller, target, [own.id, missing])).rejects.toMatchObject({ code: "ASSET_NOT_FOUND" });
  }
  expect(await uow.read(r => r.assets.listBySourceId(source.id))).toHaveLength(0);
  for (const ids of [[], [own.id, own.id], ["x"], Array.from({ length: 51 }, uuidv7)]) {
    await expect(library.reuse(caller, target, ids)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  }
  await expect(library.reuse(other.caller, target, [own.id])).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  const foreignNote = await note(other.caller, await ensureDefaultHubSource(uow, other.caller, other.workspaceId), "Theirs");
  for (const destination of [{ documentId: foreignNote.documentId }, { documentId: uuidv7() }, { documentId: "x" }, { parentId: uuidv7() }]) {
    await expect(library.reuse(caller, { workspaceId, ...destination }, [own.id])).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  }
  const { documentId } = await note(caller, source.id, "Locked", folderId);
  await pool.query("UPDATE knowledge_documents SET locked_at = NOW(6), locked_by = ? WHERE id = ?", [caller.identity.id, documentId]);
  await expect(library.reuse(caller, { workspaceId, documentId }, [own.id])).rejects.toMatchObject({ code: "DOCUMENT_LOCKED" });
  const synced = await createSourceFixture(pool, { owner: caller.identity, managed: true });
  await expect(library.reuse(caller, { workspaceId, parentId: synced.folderId }, [own.id])).rejects.toMatchObject({ code: "SOURCE_MANAGED_READ_ONLY" });

  await pool.query("UPDATE workspaces SET lifecycle_state = 'ARCHIVED' WHERE id = ?", [workspaceId]);
  for (const refused of [() => library.list(caller, workspaceId), () => library.thumbnail(caller, workspaceId, own.id), () => library.reuse(caller, { workspaceId }, [own.id])]) {
    await expect(refused()).rejects.toMatchObject({ code: "WORKSPACE_ARCHIVED" });
  }
});
