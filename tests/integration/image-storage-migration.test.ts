import { expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { runMigrations } from "../../scripts/db/migrate";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";
import { createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

it("starts the clock of every existing upload at the upgrade, however old it is, and keeps its bytes", async () => {
  const handle = await provisionIsolatedDatabase("test");
  const pool = createDatabasePool({ ...databaseConfig("test"), database: handle.databaseName });
  try {
    await runMigrations(pool, migrations, { to: 42 });
    const { source } = await createSourceFixture(pool, { owner: fixtureCaller().identity });
    const id = uuidv7();
    await pool.query(
      `INSERT INTO knowledge_assets (id, source_id, source_path, source_path_hash, mime_type, metadata, created_at, updated_at, uploaded_by)
       VALUES (?, ?, 'uploads/old.webp', SHA2('uploads/old.webp', 256), 'image/webp', '{}', '2020-01-01', '2020-01-01', ?)`,
      [id, source.id, fixtureCaller().identity.id],
    );
    await pool.query("INSERT INTO knowledge_asset_blobs (asset_id, data) VALUES (?, ?)", [id, Buffer.from("kept")]);
    const [{ now }] = await pool.query("SELECT NOW(6) AS now");
    await runMigrations(pool, migrations);
    await runMigrations(pool, migrations);
    const [asset] = await pool.query(
      "SELECT a.last_used_at, a.created_at, b.data FROM knowledge_assets a JOIN knowledge_asset_blobs b ON b.asset_id = a.id WHERE a.id = ?", [id]);
    expect(asset.last_used_at.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(asset.created_at).toEqual(new Date("2020-01-01T00:00:00Z"));
    expect(asset.data).toEqual(Buffer.from("kept"));
    // The foreign key to the uploader has an index either way.
    const keys = await pool.query("SHOW INDEX FROM knowledge_assets WHERE Column_name = 'uploaded_by' AND Seq_in_index = 1");
    expect(keys.map((key: { Key_name: string }) => key.Key_name)).toContain("idx_assets_uploader");
    await expect(pool.query("DELETE FROM users WHERE id = ?", [fixtureCaller().identity.id])).rejects.toMatchObject({ errno: 1451 });
  } finally {
    await pool.end();
    await disposeIsolatedDatabase(handle);
  }
});
