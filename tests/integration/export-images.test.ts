import { posix } from "node:path";
import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { extractRevisionReferences } from "@/modules/knowledge/domain/document-links";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { documentExport, workspaceExport } from "@/server/knowledge-export";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createSourceFixture } from "../fixtures/knowledge";
import { unzip } from "../fixtures/unzip";

const IMAGE = /!\[[^\]]*\]\(([^ )]+)/g;
type Manifest = { format: number; note: string; images: { path: string; bytes: number }[]; documents: { documentId: string; path: string; status: string; imagesNotIncluded?: string[] }[] };

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const collect = async (body: ReadableStream<Uint8Array>) => {
  const files = unzip(new Uint8Array(await new Response(body).arrayBuffer()));
  return { files, manifest: JSON.parse(files.get("manifest.json")!.toString()) as Manifest };
};

async function personal(database = pool) {
  const uow = new MariaDbUnitOfWork(database);
  const images = new NoteImageService(uow);
  const hub = new HubKnowledgeCommandServiceImpl(uow);
  const id = uuidv7();
  const caller = callerFromIdentity({ id, emp_id: "ZIP-" + id, name: "Image owner", org_code: "IMG" });
  await uow.run(r => r.users.upsertIdentity(caller.identity));
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(id);
  const workspaceId = workspace.id;
  const sourceId = await ensureDefaultHubSource(uow, caller, workspaceId);
  return {
    services: { queries: new KnowledgeQueryServiceImpl(uow), images }, hub, uow, caller, workspaceId, sourceId,
    upload: async (name: string, size = 40) => {
      const { url } = await images.upload(caller, { workspaceId }, async () => ({ bytes: Buffer.alloc(size, name), width: 1200, height: 600 }));
      return url;
    },
    note: (title: string, markdown: string, parentId: string | null = null, source = sourceId) => hub.createDocument(caller, { title, markdown, metadata: {}, sourceId: source, parentId }),
  };
}
const idOf = (url: string) => url.split("/").at(-1)!;

it("packs the images of every document once, at addresses that work from the document's own folder", async () => {
  const space = await personal();
  const { hub, caller, sourceId, workspaceId, services } = space;
  const [first, second, archived, linked] = [await space.upload("first"), await space.upload("second"), await space.upload("archived"), await space.upload("linked")];
  const project = await hub.createFolder(caller, { sourceId, parentId: null, name: "專案：甲/乙?" });
  const nested = await hub.createFolder(caller, { sourceId, parentId: project.treeNodeId, name: "Notes." });
  const { source } = await createSourceFixture(pool, { owner: caller.identity });
  // An image of one Source cannot be saved into another, but a synced file can name it. The page shows it, so the export holds it.
  await pool.query("UPDATE knowledge_sources SET workspace_id = ? WHERE id = ?", [workspaceId, source.id]);

  const rest = `\n\n\`![code](${first})\`\n\n\`\`\`md\n![code](${first})\n\`\`\`\n\n[open](${linked}) ![elsewhere](https://example.com/a.png) ![beside](assets/a.png)\n`;
  const top = await space.note("發布流程 🎉", `![流程圖](${first} "Title")<!-- kh-image width=50% align=right -->${rest}`);
  const deep = await space.note("CON", `![a](${first}) ![b][ref] [![c](${second})](${second})\n\n[ref]: ${second} "Ref"`, nested.treeNodeId);
  const old = await space.note("Old", `![old](${archived})`, project.treeNodeId);
  await hub.archiveDocument(caller, old.documentId);
  const other = await space.note("Other source", "Words", null, source.id);
  await pool.query("UPDATE knowledge_revisions SET markdown = ? WHERE document_id = ?", [`![a](${first})`, other.documentId]);
  // The same address, written with a character reference. The page shows this one too.
  const spelled = await space.note("Spelled", `![a](&#47;api/assets/${idOf(first)})`);
  const plain = await space.note("No image", "Words");

  const { files, manifest } = await collect(await workspaceExport(services, caller, workspaceId));
  const path = (note: { documentId: string }) => manifest.documents.find(({ documentId }) => documentId === note.documentId)!.path;
  const text = (note: { documentId: string }) => files.get(path(note))!.toString();

  expect(manifest.format).toBe(2);
  expect([...files.keys()].sort()).toEqual([...manifest.documents.map(({ path }) => path), ...manifest.images.map(({ path }) => path), "manifest.json"].sort());
  expect(manifest.images.map(({ path }) => path).sort()).toEqual([first, second, archived].map(url => `images/${idOf(url)}.webp`).sort());
  for (const image of manifest.images) expect(files.get(image.path)).toHaveLength(image.bytes);
  expect(manifest.documents.some(document => "imagesNotIncluded" in document)).toBe(false);

  const shown = (note: { documentId: string }) => [...text(note).matchAll(IMAGE)].map(([, address]) => address)
    .filter(address => address.startsWith("..")).map(address => files.get(posix.join(posix.dirname(path(note)), address))?.toString().slice(0, 8));
  expect(shown(top)).toEqual(["firstfir"]);
  expect(shown(deep)).toEqual(["firstfir", "secondse"]);
  expect(shown(old)).toEqual(["archived"]);
  for (const note of [other, spelled]) expect(shown(note)).toEqual(["firstfir"]);
  expect(text(top)).toContain(`![流程圖](../images/${idOf(first)}.webp "Title")<!-- kh-image width=50% align=right -->${rest}`);
  expect(text(deep)).toContain(`](${second})\n\n[ref]: ../../../images/${idOf(second)}.webp "Ref"`);
  expect(text(plain)).toBe((await import("@/lib/markdown-export")).exportMarkdown({ title: "No image", markdown: "Words", metadata: { title: "No image" } }));
  // Names that Windows and macOS take, whatever the titles hold.
  for (const name of files.keys()) for (const part of name.split("/")) {
    expect(part).not.toMatch(/[<>:"\\|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i);
    expect(part).toBe(part.normalize("NFC"));
  }
});

it("packs exactly the images that could be opened, and names the others", async () => {
  const space = await personal();
  const stranger = await personal();
  const { caller, workspaceId, sourceId, services, uow } = space;
  const mine = await space.upload("mine");
  const unpublished = await stranger.upload("unpublished");
  const colleague = await space.upload("colleague");
  const lost = await space.upload("lost");
  const synced = uuidv7();
  await uow.run(r => r.assets.insert({ id: synced, sourceId, sourcePath: "docs/a.webp", contentHash: null, mimeType: "image/webp", metadata: { sizeBytes: 40 }, createdAt: new Date() }));
  const urls = [mine, unpublished, colleague, lost, `/api/assets/${synced}`, `/api/assets/${uuidv7()}`];
  const note = await space.note("All", urls.map(url => `![Image](${url})`).join("\n\n") + `\n\n![Small](${mine}?w=320)`);
  // Someone else's, kept by a saved version here; and one whose bytes are gone.
  await pool.query("UPDATE knowledge_assets SET uploaded_by = ? WHERE id = ?", [stranger.caller.identity.id, idOf(colleague)]);
  await pool.query("DELETE FROM knowledge_asset_blobs WHERE asset_id = ?", [idOf(lost)]);

  const opens = await Promise.all(urls.map(url => services.images.read(caller, idOf(url)).then(() => true, () => false)));
  expect(opens).toEqual([true, false, true, false, false, false]);
  const { files, manifest } = await collect(await workspaceExport(services, caller, workspaceId));
  expect(manifest.images.map(({ path }) => path).sort()).toEqual(urls.filter((_, index) => opens[index]).map(url => `images/${idOf(url)}.webp`).sort());
  const entry = manifest.documents.find(({ documentId }) => documentId === note.documentId)!;
  expect(entry.imagesNotIncluded).toEqual([...urls.filter((_, index) => !opens[index]), `${mine}?w=320`]);
  const markdown = files.get(entry.path)!.toString();
  expect([...markdown.matchAll(IMAGE)].map(([, address]) => address)).toEqual([...urls.map((url, index) => opens[index] ? `../images/${idOf(url)}.webp` : url), `${mine}?w=320`]);
  expect(extractRevisionReferences(markdown).imageIds).toEqual(urls.filter((_, index) => !opens[index]).map(idOf));
});

it("gives one document with its images, or nothing where it shows none", async () => {
  const space = await personal();
  const { caller, services, hub } = space;
  const [shown, missing] = [await space.upload("shown"), `/api/assets/${uuidv7()}`];
  const folder = await hub.createFolder(caller, { sourceId: space.sourceId, parentId: null, name: "Deep" });
  const note = await space.note("單一文件", `![a](${shown}) ![b](${missing})`, folder.treeNodeId);
  const document = await services.queries.getDocument(caller, note.documentId);
  const { files, manifest } = await collect((await documentExport(services.images, caller, document))!);
  const name = `單一文件-${note.documentId}.md`;
  expect([...files.keys()]).toEqual([name, `images/${idOf(shown)}.webp`, "manifest.json"]);
  expect(files.get(name)!.toString()).toContain(`![a](images/${idOf(shown)}.webp) ![b](${missing})`);
  expect(manifest.documents).toEqual([{ documentId: note.documentId, sourceId: space.sourceId, path: name, status: "ACTIVE", revisionNo: 1, imagesNotIncluded: [missing] }]);

  for (const markdown of ["Words", `[open](${shown}) \`![a](${shown})\``, "![a](https://example.com/a.png)"]) {
    const plain = await space.note("Plain", markdown);
    expect(await documentExport(services.images, caller, await services.queries.getDocument(caller, plain.documentId)), markdown).toBeNull();
  }
});

it("holds no connection while it is sent, changes nothing, and never looks whole when an image goes missing", async () => {
  // With one connection, whatever holds it makes the next one wait.
  const single = createDatabasePool({ ...databaseConfig("test"), connectionLimit: 1, acquireTimeout: 1000 });
  try {
    const space = await personal(single);
    const { caller, services, workspaceId } = space;
    const urls = [await space.upload("one"), await space.upload("two"), await space.upload("three")];
    await space.note("Images", urls.map(url => `![Image](${url})`).join("\n\n"));
    await single.query("UPDATE knowledge_assets SET last_used_at = '2026-01-01' WHERE id IN (?)", [urls.map(idOf)]);

    const reader = (await workspaceExport(services, caller, workspaceId)).getReader();
    const parts: Uint8Array[] = [];
    for (let read = 0; read < 4; read++) parts.push((await reader.read()).value!);
    expect(Buffer.concat(parts).includes("oneoneone")).toBe(true);
    expect(await single.query("SELECT COUNT(*) AS n FROM knowledge_assets WHERE id IN (?) AND last_used_at = '2026-01-01'", [urls.map(idOf)])).toEqual([{ n: 3 }]);

    await single.query("DELETE FROM knowledge_revision_assets WHERE asset_id = ?", [idOf(urls[2])]);
    await single.query("DELETE FROM knowledge_assets WHERE id = ?", [idOf(urls[2])]);
    await expect((async () => { for (;;) { const { done, value } = await reader.read(); if (done) return; parts.push(value); } })()).rejects.toMatchObject({ code: "ASSET_NOT_FOUND" });
    const sent = Buffer.concat(parts);
    expect(sent.includes("twotwotwo")).toBe(true);
    expect(() => unzip(sent)).toThrow("No end");
  } finally {
    await single.end();
  }
});
