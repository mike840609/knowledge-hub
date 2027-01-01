import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { makeImageCopies } from "../../scripts/db/make-image-copies";
import { runMigrations, type IsolatedDatabaseHandle } from "../../scripts/db/migrate";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";
import { createSourceFixture } from "../fixtures/knowledge";
import { detailedImage } from "../fixtures/detailed-image";

// A database of its own: the script looks at every upload there is.
let handle: IsolatedDatabaseHandle;
let pool: Pool;
beforeAll(async () => {
  handle = await provisionIsolatedDatabase("test");
  pool = createDatabasePool({ ...databaseConfig("test"), database: handle.databaseName });
  await runMigrations(pool, migrations);
});
afterAll(async () => {
  await pool.end();
  await disposeIsolatedDatabase(handle);
});
const copies = () => pool.query<{ asset_id: string; width: number }[]>("SELECT asset_id, width FROM knowledge_asset_copies ORDER BY asset_id, width");

it("gives every older upload its copies, once, and can be stopped and run again", async () => {
  const identity = { id: uuidv7(), emp_id: "OLD", name: "Image owner", org_code: "IMG" };
  const { workspaceId, folderId: parentId, source } = await createSourceFixture(pool, { owner: identity });
  const images = new NoteImageService(new MariaDbUnitOfWork(pool));
  // Uploaded by the release before: stored without copies.
  const old = async (width: number, shift: number) => images.upload(callerFromIdentity(identity), { workspaceId, parentId }, async () => (
    { bytes: await detailedImage(width, 200, { shift }), width, height: 200 }));
  const wide = await old(1300, 1);
  const broken = await old(1300, 2);
  const small = await old(700, 3);
  await old(320, 4);
  // A synced attachment has a reference and no bytes, whatever its type.
  await pool.query(
    `INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, metadata, updated_at)
     VALUES (?, ?, 'map.webp', SHA2('map.webp', 256), 'image/webp', '{"width":2000}', NOW(6))`, [uuidv7(), source.id]);
  const good = await pool.query("SELECT data FROM knowledge_asset_blobs WHERE asset_id = ?", [broken.id]);
  await pool.query("UPDATE knowledge_asset_blobs SET data = 'not an image' WHERE asset_id = ?", [broken.id]);

  expect(await makeImageCopies(pool, { dryRun: true })).toEqual({ found: 3, copied: 0, failed: 0 });
  expect(await copies()).toEqual([]);

  // One image that fails does not hold the others back, and is the only one left for the next run.
  const errors: string[] = [];
  expect(await makeImageCopies(pool, { batchSize: 1, onError: message => errors.push(message) })).toEqual({ found: 3, copied: 2, failed: 1 });
  expect(errors).toEqual([expect.stringContaining(broken.id)]);
  expect(await copies()).toEqual([
    { asset_id: wide.id, width: 320 }, { asset_id: wide.id, width: 1080 }, { asset_id: small.id, width: 320 },
  ]);
  expect(await makeImageCopies(pool, { dryRun: true })).toMatchObject({ found: 1 });

  await pool.query("UPDATE knowledge_asset_blobs SET data = ? WHERE asset_id = ?", [good[0].data, broken.id]);
  expect(await makeImageCopies(pool)).toEqual({ found: 1, copied: 1, failed: 0 });
  expect(await makeImageCopies(pool)).toEqual({ found: 0, copied: 0, failed: 0 });
  expect(await copies()).toHaveLength(5);
  const [{ originals }] = await pool.query("SELECT COUNT(*) AS originals FROM knowledge_asset_blobs");
  expect(originals).toBe(4);
});
