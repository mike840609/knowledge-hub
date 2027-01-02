import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { ImageStorageService } from "@/modules/sources/application/image-storage-service";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createSourceFixture } from "../fixtures/knowledge";

let pool: Pool;
let uow: MariaDbUnitOfWork;
let images: NoteImageService;
let storage: ImageStorageService;
let hub: HubKnowledgeCommandServiceImpl;
beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  uow = new MariaDbUnitOfWork(pool);
  images = new NoteImageService(uow);
  storage = new ImageStorageService(uow);
  hub = new HubKnowledgeCommandServiceImpl(uow);
});
afterAll(async () => { await pool.end(); });

async function personal() {
  const id = uuidv7();
  const caller = callerFromIdentity({ id, emp_id: "STORE-" + id, name: "Image owner", org_code: "IMG" });
  await uow.run(r => r.users.upsertIdentity(caller.identity));
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(id);
  const sourceId = await ensureDefaultHubSource(uow, caller, workspace.id);
  const workspaceId = workspace.id;
  return {
    caller, workspaceId, sourceId,
    /** An upload of so many bytes, with a copy of a tenth of them. */
    upload: (size: number, parentId?: string) => images.upload(caller, { workspaceId, parentId }, async () => ({
      bytes: Buffer.alloc(size, String(size)), width: 1200, height: 600, copies: [{ width: 320, height: 160, bytes: Buffer.alloc(size / 10, 1) }],
    })),
    note: (title: string, shown: { url: string }[], parent: { sourceId: string; parentId: string } | null = null) => hub.createDocument(caller, {
      title, markdown: shown.map(({ url }) => `![Image](${url})`).join("\n\n"), metadata: {}, sourceId: parent?.sourceId ?? sourceId, parentId: parent?.parentId ?? null,
    }),
  };
}

it("counts the person's own uploads in this space, and what could be freed at most", async () => {
  const space = await personal();
  const { caller, workspaceId } = space;
  expect(await storage.usage(caller, workspaceId)).toEqual({ images: 0, bytes: 0, copyBytes: 0, unused: { images: 0, bytes: 0 }, documents: [] });

  const { source, folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const [shown, recent, old] = [await space.upload(1000), await space.upload(2000), await space.upload(3000)];
  // The same file in another Source is stored a second time.
  const again = await space.upload(1000, folderId);
  await space.note("Shown", [shown]);
  await space.note("Mentioned", []);
  await pool.query("UPDATE knowledge_assets SET last_used_at = NOW(6) - INTERVAL 40 DAY WHERE id IN (?)", [[shown.id, old.id, again.id]]);

  // Not this person's, not uploaded, or not in this space.
  const other = await personal();
  await other.upload(5000);
  const synced = await createSourceFixture(pool, { owner: caller.identity, managed: true });
  for (const sourceId of [synced.source.id, source.id]) await uow.run(r => r.assets.insert({
    id: uuidv7(), sourceId, sourcePath: "docs/a.webp", contentHash: null, mimeType: "image/webp", metadata: { sizeBytes: 9000 }, createdAt: new Date(),
  }));

  const expected = { images: 4, bytes: 7700, copyBytes: 700, unused: { images: 2, bytes: 4400 } };
  const usage = await storage.usage(caller, workspaceId);
  expect(usage).toMatchObject({ ...expected, documents: [{ title: "Shown", images: 1, bytes: 1100 }] });
  expect({ ...await storage.totals(caller, workspaceId), documents: usage.documents }).toEqual(usage);
  expect(recent.id).not.toBe(old.id);

  for (const read of [() => storage.usage(other.caller, workspaceId), () => storage.totals(other.caller, workspaceId), () => storage.usage(caller, "x")]) {
    await expect(read()).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  }
});

it("lists the ten documents whose current version shows the most, archived ones too", async () => {
  const space = await personal();
  const { caller, workspaceId } = space;
  const { source, folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const [big, middle, small] = [await space.upload(30_000), await space.upload(20_000), await space.upload(10_000)];
  const there = await space.upload(40_000, folderId);

  const two = await space.note("Two", [middle, small, middle]);
  const elsewhere = await space.note("Elsewhere", [there], { sourceId: source.id, parentId: folderId });
  const was = await space.note("Was the largest", [big, middle, small]);
  await hub.createRevision(caller, { documentId: was.documentId, expectedCurrentRevisionId: was.revisionId, title: "Now the smallest", markdown: `![Image](${small.url})`, metadata: {} });
  const archived = await space.note("Put away", [big]);
  await hub.archiveDocument(caller, archived.documentId);
  await space.note("Without images", []);

  expect((await storage.usage(caller, workspaceId)).documents).toEqual([
    { documentId: elsewhere.documentId, sourceId: source.id, title: "Elsewhere", archived: false, images: 1, bytes: 44_000 },
    // An image in several documents counts in each of them, and once in a document that shows it twice.
    ...[{ documentId: archived.documentId, title: "Put away", archived: true, images: 1 }, { documentId: two.documentId, title: "Two", archived: false, images: 2 }]
      .sort((a, b) => (a.documentId < b.documentId ? -1 : 1)).map(row => ({ ...row, sourceId: space.sourceId, bytes: 33_000 })),
    { documentId: was.documentId, sourceId: space.sourceId, title: "Now the smallest", archived: false, images: 1, bytes: 11_000 },
  ]);
  for (let i = 0; i < 9; i++) await space.note(`More ${i}`, [big, small]);
  const { documents } = await storage.usage(caller, workspaceId);
  expect(documents.map(({ bytes }) => bytes)).toEqual([...Array(10).fill(44_000)]);
});
