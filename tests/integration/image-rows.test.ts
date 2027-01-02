import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import sharp from "sharp";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

let pool: Pool;
let uow: MariaDbUnitOfWork;
beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  uow = new MariaDbUnitOfWork(pool);
});
afterAll(async () => { await pool.end(); });

it("records every picture of a saved row, and lets go of one that is taken out", async () => {
  const images = new NoteImageService(uow);
  const hub = new HubKnowledgeCommandServiceImpl(uow);
  const shares = new DocumentShareService(uow, new RandomShareTokenIssuer());
  const { source, workspaceId } = await createSourceFixture(pool);
  const owner = fixtureCaller();
  const { documentId, revisionId } = await hub.createDocument(owner, { sourceId: source.id, parentId: null, title: "Rows", markdown: "Initial", metadata: {} });
  const upload = (background: string) => images.upload(owner, { workspaceId, documentId }, async () => ({
    bytes: await sharp({ create: { width: 50, height: 20, channels: 3, background } }).webp().toBuffer(), width: 50, height: 20,
  }));
  const [first, second, third] = [await upload("red"), await upload("green"), await upload("blue")];
  const row = `![First](${first.url})<!-- kh-image width=50% align=right -->[![Second](${second.url})](https://example.com)\n![Third](${third.url} "Title")<!-- kh-image-row -->`;
  const saved = await hub.createRevision(owner, {
    documentId, expectedCurrentRevisionId: revisionId, saveMode: "AUTOSAVE", title: "Rows", markdown: `Before\n\n${row}\n\nAfter`, metadata: {},
  });
  const recorded = () => uow.read(async r => Promise.all([first, second, third].map(({ id }) => r.imageReferences.hasSavedReference(id))));
  expect(await recorded()).toEqual([true, true, true]);
  // A share serves what the current revision refers to, and nothing else.
  const token = (await shares.create(owner, { documentId })).path.slice(3);
  for (const { id } of [first, second, third]) expect((await shares.readSharedImage(token, id)).byteLength).toBeGreaterThan(0);

  await hub.createRevision(owner, {
    documentId, expectedCurrentRevisionId: saved.revisionId, saveMode: "AUTOSAVE", title: "Rows",
    markdown: `![First](${first.url})![Third](${third.url})<!-- kh-image-row -->`, metadata: {},
  });
  expect(await recorded()).toEqual([true, false, true]);
  await expect(shares.readSharedImage(token, second.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
});
