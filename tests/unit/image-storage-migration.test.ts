import { expect, it } from "vitest";
import { migrations } from "@/infrastructure/database/mariadb/migrations";

it("043 adds the copies table and a use date without rewriting or removing a single asset", () => {
  const migration = migrations.find(item => item.version === 43);
  expect(migration?.name).toBe("image-storage");
  const sql = migration!.statements.join("\n");
  expect(sql).toContain("CREATE TABLE knowledge_asset_copies");
  expect(sql).toContain("PRIMARY KEY (asset_id, width)");
  expect(sql).toContain("FOREIGN KEY (asset_id) REFERENCES knowledge_assets(id) ON DELETE CASCADE");
  expect(sql).toContain("ADD COLUMN last_used_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)");
  expect(sql).toContain("(uploaded_by, created_at, id)");
  for (const statement of migration!.statements) {
    expect(statement).not.toMatch(/\b(?:UPDATE|INSERT|TRUNCATE|REPLACE)\b/i);
    expect(statement).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(statement).not.toMatch(/\bDROP\b/i);
  }
});
