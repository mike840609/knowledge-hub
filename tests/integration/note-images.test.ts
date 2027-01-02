import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import sharp from "sharp";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import type { SourceRepositories, SourceUnitOfWork } from "@/modules/sources/ports/unit-of-work";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { SourceApplicationService } from "@/modules/sources/application/source-version-guard";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { parseCreateDocumentInput } from "@/server/authoring-input";
import { workspaceExport } from "@/server/knowledge-export";
import { createDocumentForAnySource, createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

let pool: Pool;
let uow: MariaDbUnitOfWork;
let images: NoteImageService;
let hub: HubKnowledgeCommandServiceImpl;
let shares: DocumentShareService;
const picture = async (background = "blue") => ({
  bytes: await sharp({ create: { width: 50, height: 20, channels: 3, background } }).webp().toBuffer(), width: 50, height: 20,
});
const content = (url: string) => ({ title: "Illustration", markdown: `![Example](${url})`, metadata: {} });
beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  uow = new MariaDbUnitOfWork(pool);
  images = new NoteImageService(uow);
  hub = new HubKnowledgeCommandServiceImpl(uow);
  shares = new DocumentShareService(uow, new RandomShareTokenIssuer());
});
afterAll(async () => { await pool.end(); });

async function personal() {
  const id = uuidv7();
  const caller = callerFromIdentity({ id, emp_id: "IMG-" + id, name: "Image owner", org_code: "IMG" });
  await uow.run(r => r.users.upsertIdentity(caller.identity));
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(id);
  return { caller, workspaceId: workspace.id };
}

it("packages saved images in archived sources, without draft uploads, old pictures or another library's bytes", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const queries = new KnowledgeQueryServiceImpl(uow);
  const archived = await images.upload(caller, { workspaceId }, picture);
  const draft = await images.upload(caller, { workspaceId }, () => picture("red"));
  const historical = await images.upload(caller, { workspaceId }, () => picture("green"));
  const outsider = await personal();
  const foreign = await images.upload(outsider.caller, { workspaceId: outsider.workspaceId }, () => picture("purple"));
  const foreignSource = await ensureDefaultHubSource(uow, outsider.caller, outsider.workspaceId);
  await hub.createDocument(outsider.caller, { sourceId: foreignSource, parentId: null, ...content(foreign.url) });
  const old = await hub.createDocument(caller, { sourceId, parentId: null, ...content(historical.url) });
  const { treeNodeId: parentId } = await hub.createFolder(caller, { sourceId, parentId: null, name: "筆記" });
  const saved = `![Sun][ref]<!-- kh-image width=75% align=right -->\n\n[ref]: ${archived.url} "Photo"\n`;
  const doc = await hub.createDocument(caller, { sourceId, parentId, title: "照片", markdown: saved, metadata: {} });
  await hub.createRevision(caller, {
    documentId: old.documentId, expectedCurrentRevisionId: old.revisionId, title: "Updated", metadata: {},
    markdown: `![Unrelated](${foreign.url})\n\n\`![Example](${draft.url})\``,
  });
  await hub.archiveDocument(caller, doc.documentId);
  await new SourceApplicationService(uow).archiveSource(caller, sourceId);

  const zip = Buffer.from(await workspaceExport(queries, caller, workspaceId));
  const file = `assets/${archived.id}.webp`;
  expect(zip.includes(Buffer.from(saved.replace(archived.url, "../../" + file)))).toBe(true);
  expect(zip.includes(Buffer.from(`![Unrelated](${foreign.url})`))).toBe(true);
  expect(zip.includes(Buffer.from('"unavailableImageCount": 1'))).toBe(true);
  expect(zip.includes((await picture()).bytes)).toBe(true);
  for (const [id, color] of [[draft.id, "red"], [historical.id, "green"], [foreign.id, "purple"]]) {
    expect(zip.includes(Buffer.from(`assets/${id}.webp`))).toBe(false);
    expect(zip.includes((await picture(color)).bytes)).toBe(false);
  }
  await expect(workspaceExport(queries, outsider.caller, workspaceId)).rejects.toMatchObject({ code: "WORKSPACE_ACCESS_DENIED" });
  const legacy = Buffer.from(await workspaceExport(queries, caller, workspaceId, { includeImages: false }));
  expect(legacy.includes(Buffer.from(saved))).toBe(true);
  expect(legacy.includes((await picture()).bytes)).toBe(false);
});

// Interleave a real commit on a second connection after an authorization read.
// Both the grant and the bytes still come from the real MariaDB repositories.
function interleavedRead(install: (r: SourceRepositories) => void): SourceUnitOfWork {
  return {
    run: (work, ...options) => uow.run(r => {
      install(r);
      return work(r);
    }, ...options),
    read: uow.read.bind(uow),
    runWithCreatorQuotaLock: uow.runWithCreatorQuotaLock.bind(uow),
  };
}

it.each(["picture", "page"])("never lends a revoked grant to a new %s committed during the read", async kind => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { documentId, revisionId } = await hub.createDocument(caller, {
    title: "Initial", markdown: "Published", metadata: {}, sourceId, parentId: null,
  });
  const image = await images.upload(caller, { workspaceId }, picture);
  const link = await shares.create(caller, { documentId });
  const token = link.path.slice(3);
  const reading = interleavedRead(r => {
    const find = r.shareLinks.findByToken.bind(r.shareLinks);
    r.shareLinks.findByToken = async id => {
      const grant = await find(id);
      await shares.revoke(caller, link.id);
      await hub.createRevision(caller, { documentId, expectedCurrentRevisionId: revisionId, ...content(image.url) });
      return grant;
    };
  });
  const reader = new DocumentShareService(reading, new RandomShareTokenIssuer());
  if (kind === "picture") {
    await expect(reader.readSharedImage(token, image.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
  } else {
    await expect(reader.readShared(token, { recordView: false })).resolves.toMatchObject({ markdown: "Published" });
  }
  await expect(shares.readShared(token)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it.each(["page", "target", "image"])("checks expiry inside the %s snapshot even if waiting for a connection crossed expiry", async kind => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const image = await images.upload(caller, { workspaceId }, picture);
  const { documentId } = await hub.createDocument(caller, { ...content(image.url), sourceId, parentId: null });
  const link = await shares.create(caller, { documentId, expiresInDays: 1 });
  const token = link.path.slice(3);
  let now = new Date(link.expiresAt!.getTime() - 1);
  const reading = interleavedRead(() => { now = link.expiresAt!; });
  const reader = new DocumentShareService(reading, new RandomShareTokenIssuer(), () => now);
  const result = kind === "page" ? reader.readShared(token, { recordView: false })
    : kind === "target" ? reader.readSharedTarget(token) : reader.readSharedImage(token, image.id);
  await expect(result).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it("does not expose a new folder landing page through an opening link revoked during lookup", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { treeNodeId } = await hub.createFolder(caller, { sourceId, parentId: null, name: "Empty" });
  const link = await shares.createForFolder(caller, { folderNodeId: treeNodeId });
  const reading = interleavedRead(r => {
    const find = r.shareLinks.findByToken.bind(r.shareLinks);
    r.shareLinks.findByToken = async id => {
      const grant = await find(id);
      await shares.revoke(caller, link.id);
      await hub.createDocument(caller, { sourceId, parentId: treeNodeId, markdown: "Private", title: "Later", metadata: {} });
      return grant;
    };
  });
  const reader = new DocumentShareService(reading, new RandomShareTokenIssuer());
  await expect(reader.readSharedTarget(link.path.slice(3))).resolves.toEqual({ kind: "FOLDER", documentId: null, audience: "LINK" });
});

it("does not give a removed recipient access to an image published after removal", async () => {
  const { caller, workspaceId } = await personal();
  const reader = (await personal()).caller.identity.id;
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { documentId, revisionId } = await hub.createDocument(caller, {
    sourceId, title: "Initial", markdown: "Before", metadata: {}, parentId: null,
  });
  const image = await images.upload(caller, { workspaceId, documentId }, picture);
  const link = await shares.create(caller, { documentId, recipients: [reader] });
  const reading = interleavedRead(r => {
    const check = r.shareLinks.findByToken.bind(r.shareLinks);
    r.shareLinks.findByToken = async token => {
      const grant = await check(token);
      await shares.removeRecipient(caller, link.id, reader);
      await hub.createRevision(caller, { documentId, expectedCurrentRevisionId: revisionId, ...content(image.url) });
      return grant;
    };
  });
  const service = new DocumentShareService(reading, new RandomShareTokenIssuer());
  const denied = { code: "SHARE_LINK_NOT_FOUND" };
  await expect(service.readSharedImage(link.path.slice(3), image.id, undefined, reader)).rejects.toMatchObject(denied);
  await expect(shares.readSharedImage(link.path.slice(3), image.id, undefined, reader)).rejects.toMatchObject(denied);
});

it("uploads to Notes before the first document exists, stores one binary for concurrent retries and isolates authors", async () => {
  const { caller, workspaceId } = await personal();
  const file = await picture();
  const [image, retry] = await Promise.all([1, 2].map(() => images.upload(caller, { workspaceId }, async () => file)));
  expect(retry.id).toBe(image.id);
  expect(image.url).toBe("/api/assets/" + image.id);
  expect(Buffer.from(await images.read(caller, image.id))).toEqual(file.bytes);
  const rows = await pool.query("SELECT a.mime_type, b.data FROM knowledge_asset_blobs b JOIN knowledge_assets a ON a.id=b.asset_id WHERE a.uploaded_by=?", [caller.identity.id]);
  expect(rows).toHaveLength(1);
  expect(rows[0].mime_type).toBe("image/webp");
  expect(rows[0].data).toEqual(file.bytes);

  const other = await personal();
  await expect(images.read(other.caller, image.id)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  const sourceId = await ensureDefaultHubSource(uow, other.caller, other.workspaceId);
  const foreign = await hub.createDocument(other.caller, { ...content(image.url), sourceId, parentId: null });
  const link = await shares.create(other.caller, { documentId: foreign.documentId });
  await expect(shares.readSharedImage(link.path.slice(3), image.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it("keeps an upload attached to the default Notes source after a rename", async () => {
  const { caller, workspaceId } = await personal();
  const image = await images.upload(caller, { workspaceId }, picture);
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  await new SourceApplicationService(uow).renameSource(caller, sourceId, "My renamed notes");
  expect(await ensureDefaultHubSource(uow, caller, workspaceId)).toBe(sourceId);
  const doc = await hub.createDocument(caller, { ...content(image.url), sourceId, parentId: null });
  const link = await shares.create(caller, { documentId: doc.documentId });
  await expect(shares.readSharedImage(link.path.slice(3), image.id)).resolves.toEqual((await picture()).bytes);
});

it("refuses displaced uploads after Notes is archived, then accepts a replacement", async () => {
  const { caller, workspaceId } = await personal();
  const before = await images.upload(caller, { workspaceId }, picture);
  const original = await ensureDefaultHubSource(uow, caller, workspaceId);
  await new SourceApplicationService(uow).archiveSource(caller, original);
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  expect(sourceId).not.toBe(original);
  const create = (url: string) => hub.createDocument(caller, { ...content(url), sourceId, parentId: null });
  await expect(create(before.url)).rejects.toMatchObject({ code: "IMAGE_SOURCE_CHANGED" });
  expect(await uow.run(r => r.tree.listBySource(sourceId))).toHaveLength(0);
  const after = await images.upload(caller, { workspaceId }, picture);
  expect(after.id).not.toBe(before.id);
  const doc = await create(after.url);
  const link = await shares.create(caller, { documentId: doc.documentId });
  await expect(shares.readSharedImage(link.path.slice(3), after.id)).resolves.toEqual((await picture()).bytes);
});

it("saves a recovered draft in Notes with its own copy of the author's images from another Hub source", async () => {
  const { caller, workspaceId } = await personal();
  const { folderId } = await createSourceFixture(pool, { owner: caller.identity });
  const upload = await images.upload(caller, { workspaceId, parentId: folderId }, picture);
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const example = "`![](" + upload.url + ")`";
  const draft = `# Recovered\n\n![Photo](${upload.url} "Title") ![Again][ref]\n\n[ref]: <${upload.url}>\n\n${example}`;
  const save = (filename: string) => hub.createDocument(caller, {
    ...parseCreateDocumentInput({ filename, markdown: draft }), sourceId,
  });
  await expect(save("ordinary.md")).rejects.toMatchObject({ code: "IMAGE_SOURCE_CHANGED" });
  const doc = await save("copy.kh-recovery.md");
  await save("copy.kh-recovery.md");
  const copies = await uow.read(r => r.assets.listBySourceId(sourceId));
  expect(copies).toHaveLength(1);
  const copy = copies[0];
  expect(copy.id).not.toBe(upload.id);
  const markdown = await uow.read(async r => (await r.revisions.findCurrent(doc.documentId))?.markdown);
  expect(markdown).toBe(draft.slice(0, -example.length).replaceAll(upload.id, copy.id) + example);
  const { path } = await shares.create(caller, { documentId: doc.documentId });
  await expect(shares.readSharedImage(path.slice(3), copy.id)).resolves.toEqual((await picture()).bytes);
  await expect(shares.readSharedImage(path.slice(3), upload.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it("does not copy an image from a different workspace in a recovery file", async () => {
  const other = await personal();
  const upload = await images.upload(other.caller, { workspaceId: other.workspaceId }, picture);
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const doc = await hub.createDocument(caller, {
    ...parseCreateDocumentInput({ filename: "copy.kh-recovery.md", markdown: content(upload.url).markdown }), sourceId,
  });
  expect(await uow.read(r => r.assets.listBySourceId(sourceId))).toHaveLength(0);
  const { path } = await shares.create(caller, { documentId: doc.documentId });
  await expect(shares.readSharedImage(path.slice(3), upload.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it.each(["document", "folder", "source"])("serves only the current picture to a named %s recipient or owner", async kind => {
  const { caller, workspaceId } = await personal();
  const reader = (await personal()).caller;
  const outsider = (await personal()).caller;
  const recipients = [reader.identity.id];
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { treeNodeId: parentId } = await hub.createFolder(caller, { sourceId, parentId: null, name: "Folder" });
  const image = await images.upload(caller, { workspaceId }, picture);
  const draft = await images.upload(caller, { workspaceId }, () => picture("purple"));
  const doc = await hub.createDocument(caller, { ...content(image.url), sourceId, parentId });
  const link = kind === "document" ? await shares.create(caller, { documentId: doc.documentId, recipients })
    : kind === "folder" ? await shares.createForFolder(caller, { folderNodeId: parentId, recipients })
      : await shares.createForSource(caller, { sourceId, recipients });
  const token = link.path.slice(3);
  const id = kind === "document" ? undefined : doc.documentId;
  const denied = { code: "SHARE_LINK_NOT_FOUND" };
  const read = (user?: string) => shares.readSharedImage(token, image.id, id, user);
  await expect(read()).rejects.toMatchObject(denied);
  await expect(read(outsider.identity.id)).rejects.toMatchObject(denied);
  await expect(images.read(reader, image.id)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  await expect(shares.readSharedImage(token, draft.id, id, reader.identity.id)).rejects.toMatchObject(denied);
  await expect(read(caller.identity.id)).resolves.toEqual((await picture()).bytes);
  await expect(read(reader.identity.id)).resolves.toEqual((await picture()).bytes);
  await expect(shares.readSharedImage(token, image.id, id ? undefined : doc.documentId, reader.identity.id)).rejects.toMatchObject(denied);
  await shares.removeRecipient(caller, link.id, reader.identity.id);
  await expect(read(reader.identity.id)).rejects.toMatchObject(denied);
  await expect(read(caller.identity.id)).resolves.toEqual((await picture()).bytes);
});

it("stores a folder draft in the same Hub source as its new document and validates folder access", async () => {
  const { caller, workspaceId } = await personal();
  const { source, folderId: parentId } = await createSourceFixture(pool, { owner: caller.identity });
  const image = await images.upload(caller, { workspaceId, parentId }, picture);
  const { documentId } = await hub.createDocument(caller, { sourceId: source.id, parentId, ...content(image.url) });
  const token = (await shares.createForSource(caller, { sourceId: source.id })).path.slice(3);
  await expect(shares.readSharedImage(token, image.id, documentId)).resolves.toEqual((await picture()).bytes);
  const other = await personal();
  let decoded = false;
  await expect(images.upload(other.caller, { workspaceId: other.workspaceId, parentId }, async () => {
    decoded = true;
    return picture();
  })).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  expect(decoded).toBe(false);
  await hub.archiveDocument(caller, documentId);
  await expect(shares.readSharedImage(token, image.id, documentId)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it("rechecks the page lock after decoding and rejects locked pages before decoding", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { documentId } = await hub.createDocument(caller, { sourceId, title: "Page", markdown: "Some content", metadata: {}, parentId: null });
  let decoded = 0;
  const lock = async () => {
    decoded++;
    await hub.setDocumentLock(caller, documentId, true);
    return picture();
  };
  for (let i = 0; i < 2; i++) {
    await expect(images.upload(caller, { workspaceId, documentId }, lock)).rejects.toMatchObject({ code: "DOCUMENT_LOCKED" });
  }
  expect(decoded).toBe(1);
  expect(await uow.read(r => r.assets.listBySourceId(sourceId))).toHaveLength(0);
});

it("prunes the working image reference while retaining a checkpoint image for the owner", async () => {
  const { source, workspaceId } = await createSourceFixture(pool);
  const owner = fixtureCaller();
  const { documentId, revisionId } = await hub.createDocument(owner, {
    sourceId: source.id, parentId: null, title: "Revisions", markdown: "Initial", metadata: {},
  });
  const target = { workspaceId, documentId };
  const temporary = await images.upload(owner, target, picture);
  const retained = await images.upload(owner, target, () => picture("pink"));
  const working = await hub.createRevision(owner, {
    ...content(temporary.url), documentId, expectedCurrentRevisionId: revisionId, saveMode: "AUTOSAVE",
  });
  const saved = (id: string) => uow.read(r => r.imageReferences.hasSavedReference(id));
  expect(await saved(temporary.id)).toBe(true);
  const next = await hub.createRevision(owner, {
    ...content(retained.url), documentId, expectedCurrentRevisionId: working.revisionId, saveMode: "AUTOSAVE",
  });
  expect(await saved(temporary.id)).toBe(false);
  await hub.createRevision(owner, {
    documentId, expectedCurrentRevisionId: next.revisionId, saveMode: "CHECKPOINT",
    title: "Revisions", markdown: "No pictures", metadata: {},
  });
  expect(await saved(retained.id)).toBe(true);
  await expect(images.read(owner, retained.id)).resolves.toEqual((await picture("pink")).bytes);
});

it("refuses synced, mismatched and archived targets and rechecks after decoding", async () => {
  const owner = fixtureCaller();
  const synced = await createSourceFixture(pool, { managed: true });
  const readOnly = await createDocumentForAnySource(pool, synced.source.id, synced.folderId);
  await expect(images.upload(owner, { workspaceId: synced.workspaceId, documentId: readOnly.documentId }, picture))
    .rejects.toMatchObject({ code: "SOURCE_MANAGED_READ_ONLY" });
  const { source, folderId, workspaceId } = await createSourceFixture(pool);
  const { documentId } = await createDocumentForAnySource(pool, source.id, folderId);
  const other = await personal();
  await expect(images.upload(other.caller, { workspaceId: other.workspaceId, documentId }, picture)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  await expect(images.upload(owner, { workspaceId, documentId }, async () => {
    await hub.archiveDocument(owner, documentId);
    return picture();
  })).rejects.toMatchObject({ code: "DOCUMENT_ARCHIVED" });
  expect(await uow.run(r => r.assets.listBySourceId(source.id))).toHaveLength(0);
});

it("does not publish a private upload when a copied note has image syntax as an example in its title", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const image = await images.upload(caller, { workspaceId }, picture);
  const title = `![Example](${image.url})`;
  const original = await hub.createDocument(caller, {
    sourceId, parentId: null, title, markdown: "# `" + title + "`", metadata: {},
  });
  const copy = await hub.duplicateDocument(caller, original.documentId);
  const link = await shares.create(caller, { documentId: copy.documentId });
  await expect(shares.readSharedImage(link.path.slice(3), image.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});

it("retains an image from the opening H1 when sharing a duplicate", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const image = await images.upload(caller, { workspaceId }, picture);
  const original = await hub.createDocument(caller, {
    sourceId, parentId: null, title: "Report Chart", markdown: `# Report ![Chart](${image.url})\n\nBody`, metadata: {},
  });
  const copy = await hub.duplicateDocument(caller, original.documentId);
  const link = await shares.create(caller, { documentId: copy.documentId });
  const token = link.path.slice(3);
  await expect(shares.readSharedImage(token, image.id)).resolves.toEqual((await picture()).bytes);
  await expect(shares.readShared(token)).resolves.toMatchObject({
    title: "Report Chart copy", markdown: `# Report Chart copy\n\n![Chart](${image.url})\n\nBody`,
  });
});

it("serves only current, in-scope images through document and folder links, retaining older versions for owners", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  const { treeNodeId: parentId } = await hub.createFolder(caller, { sourceId, parentId: null, name: "Shared" });
  const first = await images.upload(caller, { workspaceId }, picture);
  const second = await images.upload(caller, { workspaceId }, () => picture("red"));
  const { documentId, revisionId, treeNodeId } = await hub.createDocument(caller, { ...content(first.url), sourceId, parentId });
  const link = await shares.create(caller, { documentId });
  const token = link.path.slice(3);
  const folder = (await shares.createForFolder(caller, { folderNodeId: parentId })).path.slice(3);
  const dead = { code: "SHARE_LINK_NOT_FOUND" };
  await expect(shares.readSharedImage(token, first.id, documentId)).rejects.toMatchObject(dead);
  await expect(shares.readSharedImage(token, second.id)).rejects.toMatchObject(dead);
  await expect(shares.readSharedImage(folder, first.id)).rejects.toMatchObject(dead);
  expect(Buffer.from(await shares.readSharedImage(folder, first.id, documentId))).toEqual((await picture()).bytes);
  expect(Buffer.from(await shares.readSharedImage(token, first.id))).toEqual((await picture()).bytes);
  expect((await shares.list(caller, documentId))[0].totalViews).toBe(0);
  await hub.moveTreeNode(caller, { nodeId: treeNodeId, newParentId: null, newPosition: 0 });
  await expect(shares.readSharedImage(folder, first.id, documentId)).rejects.toMatchObject(dead);
  const copy = await hub.duplicateDocument(caller, documentId);
  const copyToken = (await shares.create(caller, { documentId: copy.documentId })).path.slice(3);
  await hub.createRevision(caller, { ...content(second.url), expectedCurrentRevisionId: revisionId, documentId });
  await expect(shares.readSharedImage(token, first.id)).rejects.toMatchObject(dead);
  expect(Buffer.from(await images.read(caller, first.id))).toEqual((await picture()).bytes);
  expect(Buffer.from(await shares.readSharedImage(copyToken, first.id))).toEqual((await picture()).bytes);
  expect(Buffer.from(await shares.readSharedImage(token, second.id))).toEqual((await picture("red")).bytes);
  const future = new DocumentShareService(uow, new RandomShareTokenIssuer(), () => new Date(link.expiresAt!.getTime() + 1));
  await expect(future.readSharedImage(token, second.id)).rejects.toMatchObject(dead);
  await shares.revoke(caller, link.id);
  await expect(shares.readSharedImage(token, second.id)).rejects.toMatchObject(dead);
});

it("hides the lifecycle and ownership of inaccessible uploads before reading the file", async () => {
  const stranger = await personal();
  const synced = await createSourceFixture(pool, { managed: true });
  const { documentId } = await createDocumentForAnySource(pool, synced.source.id, synced.folderId);
  let decoded = false;
  const decode = () => { decoded = true; return picture(); };
  await expect(images.upload(stranger.caller, { workspaceId: stranger.workspaceId, documentId }, decode))
    .rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  await expect(images.upload(stranger.caller, { workspaceId: synced.workspaceId, documentId }, decode))
    .rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
  expect(decoded).toBe(false);
});

it("rolls back the metadata if the blob write fails", async () => {
  const { caller, workspaceId } = await personal();
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  await expect(images.upload(caller, { workspaceId }, async () => ({
    bytes: new Uint8Array(), width: 1, height: 1,
  }))).rejects.toThrow();
  expect(await uow.run(r => r.assets.listBySourceId(sourceId))).toHaveLength(0);
});
