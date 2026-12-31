import { expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { runMigrations } from "../../scripts/db/migrate";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";
import { createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

it("upgrades a populated 041 database without turning a Folder Sync reference into an uploaded image", async () => {
  const handle = await provisionIsolatedDatabase("test");
  const pool = createDatabasePool({ ...databaseConfig("test"), database: handle.databaseName });
  try {
    await runMigrations(pool, migrations, { to: 41 });
    const { source } = await createSourceFixture(pool, { managed: true });
    const assetId = uuidv7();
    const path = "illustrations/map.webp";
    await pool.query(
      `INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, metadata, updated_at)
       VALUES (?, ?, ?, SHA2(?, 256), 'image/webp', '{"label":"Local map"}', NOW(6))`,
      [assetId, source.id, path, path],
    );
    await runMigrations(pool, migrations);
    // The deploy migration command is safe to repeat.
    await runMigrations(pool, migrations);
    const uow = new MariaDbUnitOfWork(pool);
    const asset = await uow.read(r => r.assets.findBySourcePath(source.id, path));
    expect(asset).toMatchObject({ id: assetId, mimeType: "image/webp", metadata: { label: "Local map" } });
    expect(asset?.uploadedBy).toBeUndefined();
    expect(await uow.read(r => r.assetStorage.get(assetId))).toBeNull();
    await expect(new NoteImageService(uow).read(fixtureCaller(), assetId)).rejects.toMatchObject({ code: "ASSET_NOT_FOUND" });
  } finally {
    await pool.end();
    await disposeIsolatedDatabase(handle);
  }
});
