import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { parseCreateDocumentInput } from "@/server/authoring-input";
import { imageCopies } from "@/server/image-copies";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createSourceFixture } from "../fixtures/knowledge";
import { detailedImage } from "../fixtures/detailed-image";

let pool: Pool;
let uow: MariaDbUnitOfWork;
let images: NoteImageService;
let hub: HubKnowledgeCommandServiceImpl;
let shares: DocumentShareService;
let photo: { bytes: Buffer; width: number; height: number; copies: Awaited<ReturnType<typeof imageCopies>> };

beforeAll(async () => {
  pool = createDatabasePool(databaseConfig("test"));
  uow = new MariaDbUnitOfWork(pool);
  images = new NoteImageService(uow);
  hub = new HubKnowledgeCommandServiceImpl(uow);
  shares = new DocumentShareService(uow, new RandomShareTokenIssuer());
  const bytes = await detailedImage(1200, 300);
  photo = { bytes, width: 1200, height: 300, copies: await imageCopies(bytes) };
  expect(photo.copies.map(copy => copy.width)).toEqual([320, 1080]);
});
afterAll(async () => { await pool.end(); });

async function personal() {
  const id = uuidv7();
  const caller = callerFromIdentity({ id, emp_id: "COPY-" + id, name: "Image owner", org_code: "IMG" });
  await uow.run(r => r.users.upsertIdentity(caller.identity));
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(id);
  return { caller, workspaceId: workspace.id };
}
// Comparing with `toEqual` would print both images when it fails.
const same = (actual: Uint8Array, expected: Uint8Array) => expect(Buffer.from(actual).equals(Buffer.from(expected))).toBe(true);
const kept = (assetId: string) => pool.query<{ width: number; height: number; size_bytes: number }[]>(
  "SELECT width, height, size_bytes FROM knowledge_asset_copies WHERE asset_id = ? ORDER BY width", [assetId]);

it("keeps the copies with the upload and serves each, and the original for any other width", async () => {
  const { caller, workspaceId } = await personal();
  const image = await images.upload(caller, { workspaceId }, async () => photo);
  expect(await kept(image.id)).toEqual(photo.copies.map(({ width, height, bytes }) => ({ width, height, size_bytes: bytes.byteLength })));
  same(await images.read(caller, image.id, 320), photo.copies[0].bytes);
  same(await images.read(caller, image.id, 1080), photo.copies[1].bytes);
  // Not kept, because the original is narrower.
  same(await images.read(caller, image.id, 1680), photo.bytes);
  same(await images.read(caller, image.id), photo.bytes);
});

it("gives a second upload of an image from before its copies, once", async () => {
  const { caller, workspaceId } = await personal();
  const { bytes, width, height } = photo;
  const before = await images.upload(caller, { workspaceId }, async () => ({ bytes, width, height }));
  expect(await kept(before.id)).toHaveLength(0);
  same(await images.read(caller, before.id, 320), bytes);
  for (let i = 0; i < 2; i++) expect((await images.upload(caller, { workspaceId }, async () => photo)).id).toBe(before.id);
  expect(await kept(before.id)).toHaveLength(2);
});

it("copies them with the image when a recovered draft is saved in another source", async () => {
  const { caller, workspaceId } = await personal();
  const { folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const upload = await images.upload(caller, { workspaceId, parentId: folderId }, async () => photo);
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  await hub.createDocument(caller, { ...parseCreateDocumentInput({ filename: "copy.kh-recovery.md", markdown: `![](${upload.url})` }), sourceId });
  const [copy] = await uow.read(r => r.assets.listBySourceId(sourceId));
  expect(copy.id).not.toBe(upload.id);
  expect(await kept(copy.id)).toEqual(await kept(upload.id));
});

it("judges a size exactly as the original, in the Hub and through a link, and never counts it as a view", async () => {
  const { caller, workspaceId } = await personal();
  const stranger = (await personal()).caller;
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const image = await images.upload(caller, { workspaceId }, async () => photo);
  const draft = await images.upload(caller, { workspaceId }, async () => ({ ...photo, bytes: await detailedImage(1200, 300, { shift: 7 }) }));
  const { documentId, revisionId } = await hub.createDocument(caller, { title: "Photo", markdown: `![](${image.url})`, metadata: {}, sourceId, parentId: null });
  const link = await shares.create(caller, { documentId });
  const token = link.path.slice(3);
  const thumbnail = photo.copies[0].bytes;
  same(await shares.readSharedImage(token, image.id, undefined, null, 320), thumbnail);
  same(await shares.readSharedImage(token, image.id, undefined, null, 1680), photo.bytes);
  for (const width of [undefined, 320, 1680]) {
    await expect(images.read(stranger, image.id, width)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
    await expect(shares.readSharedImage(token, draft.id, undefined, null, width)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
    await expect(shares.readSharedImage(token, image.id, documentId, null, width)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  }
  expect((await shares.list(caller, documentId))[0].totalViews).toBe(0);
  await hub.createRevision(caller, { documentId, expectedCurrentRevisionId: revisionId, title: "Photo", markdown: "Removed", metadata: {} });
  await expect(shares.readSharedImage(token, image.id, undefined, null, 320)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  same(await images.read(caller, image.id, 320), thumbnail);
});

it("reads the size of a revision's images with the document, for its reader and for a link's", async () => {
  const { caller, workspaceId } = await personal();
  const queries = new KnowledgeQueryServiceImpl(uow);
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { treeNodeId: parentId } = await hub.createFolder(caller, { sourceId, parentId: null, name: "Folder" });
  const first = await images.upload(caller, { workspaceId }, async () => photo);
  const second = await images.upload(caller, { workspaceId }, async () => ({ ...photo, bytes: await detailedImage(1200, 300, { shift: 9 }), copies: [] }));
  const unused = await images.upload(caller, { workspaceId }, async () => ({ ...photo, bytes: await detailedImage(1200, 300, { shift: 11 }) }));
  // A plain link and an id of nobody's are no images of this revision.
  const markdown = `![](${first.url}) ![](${first.url}) ![](${second.url}) [file](${unused.url}) ![](/api/assets/${uuidv7()})`;
  const { documentId, revisionId } = await hub.createDocument(caller, { title: "Photos", markdown, metadata: {}, sourceId, parentId });
  const expected = { [first.id]: { width: 1200, height: 300, copies: [320, 1080] }, [second.id]: { width: 1200, height: 300, copies: [] } };
  expect((await queries.getDocument(caller, documentId, { imageSizes: true })).currentRevision.imageSizes).toEqual(expected);
  // Nobody else pays for it.
  expect((await queries.getDocument(caller, documentId)).currentRevision).not.toHaveProperty("imageSizes");

  await hub.createRevision(caller, { documentId, expectedCurrentRevisionId: revisionId, title: "Photos", markdown: `![](${first.url})`, metadata: {} });
  expect((await queries.getRevision(caller, documentId, 1, { imageSizes: true })).imageSizes).toEqual(expected);
  const current = { [first.id]: expected[first.id] };
  for (const link of [await shares.create(caller, { documentId }), await shares.createForFolder(caller, { folderNodeId: parentId }), await shares.createForSource(caller, { sourceId })]) {
    const view = await shares.readShared(link.path.slice(3));
    expect((view.kind === "DOCUMENT" ? view : view.document)?.imageSizes).toEqual(current);
  }
  const plain = await hub.createDocument(caller, { title: "Words", markdown: "No image", metadata: {}, sourceId, parentId: null });
  expect((await queries.getDocument(caller, plain.documentId, { imageSizes: true })).currentRevision.imageSizes).toBeUndefined();
});
