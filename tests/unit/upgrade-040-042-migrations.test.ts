import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { readImageUpload } from "@/server/image-upload";

function migration(version: number) {
  const found = migrations.find((item) => item.version === version);
  expect(found, `migration ${version}`).toBeDefined();
  return found!;
}

describe("upgrade migrations 040-042 contracts", () => {
  it("040 widens the Source role check without rewriting Source identity or old roles", () => {
    const item = migration(40);
    expect(item.name).toBe("notes-source-role");
    const sql = item.statements.join("\n");
    expect(sql).toContain("source_role IN ('AGENT_DOCUMENTS', 'NOTES')");
    expect(sql).toContain("SET s.source_role = 'NOTES'");
    // Marking may touch only source_role: ids, names, ownership and existing
    // AGENT_DOCUMENTS roles must survive a renamed Notes upgrade.
    for (const statement of item.statements) {
      expect(statement).not.toMatch(/\b(?:DELETE|INSERT|TRUNCATE|REPLACE)\b/i);
      expect(statement).not.toMatch(/\bSET\b[^;]*\b(?:id|name|ownership|workspace_id|source_type|status)\s*=/i);
    }
    expect(sql).toContain("source_role IS NULL");
    expect(sql).toContain("source_role IN ('AGENT_DOCUMENTS', 'NOTES')");
  });

  it("041 only widens the task-search agent check so existing rows remain valid", () => {
    const item = migration(41);
    expect(item.name).toBe("task-search-codex");
    const sql = item.statements.join("\n");
    expect(sql).toContain("ALTER TABLE task_result_search");
    expect(sql).toContain("DROP CONSTRAINT ck_task_search_agent");
    expect(sql).toContain("CHECK (agent IN ('claude-code', 'opencode', 'codex'))");
    expect(sql).not.toMatch(/\b(?:UPDATE|DELETE|INSERT|TRUNCATE|DROP\s+TABLE)\b/i);
  });

  it("042 adds nullable upload metadata and blob/revision tables without changing existing assets", () => {
    const item = migration(42);
    expect(item.name).toBe("note-images");
    const sql = item.statements.join("\n");
    expect(sql).toContain("ADD COLUMN uploaded_by UUID NULL");
    expect(sql).toContain("FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT");
    expect(sql).toContain("CREATE TABLE knowledge_asset_blobs");
    expect(sql).toContain("data MEDIUMBLOB NOT NULL");
    expect(sql).toContain("OCTET_LENGTH(data) BETWEEN 1 AND 4194304");
    expect(sql).toContain("FOREIGN KEY (asset_id) REFERENCES knowledge_assets(id) ON DELETE CASCADE");
    expect(sql).toContain("CREATE TABLE knowledge_revision_assets");
    expect(sql).toContain("FOREIGN KEY (revision_id) REFERENCES knowledge_revisions(id) ON DELETE CASCADE");
    expect(sql).toContain("FOREIGN KEY (asset_id) REFERENCES knowledge_assets(id) ON DELETE RESTRICT");
    for (const statement of item.statements) {
      expect(statement).not.toMatch(/\b(?:UPDATE|INSERT|TRUNCATE|REPLACE)\b/i);
      expect(statement).not.toMatch(/\bDELETE\s+FROM\b/i);
      expect(statement).not.toMatch(/\bDROP\s+(?:TABLE|COLUMN|CONSTRAINT)\b/i);
    }
  });
});

describe("disposable container image fixture", () => {
  it("is a still PNG accepted by the real upload decoder", async () => {
    const base64 = readFileSync(path.join(process.cwd(), "tests/fixtures/note-image-restore.base64"), "utf8").trim();
    const uploaded = await readImageUpload(new Request("https://hub.test/images", {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Uint8Array.from(Buffer.from(base64, "base64")),
    }));
    expect(uploaded.width).toBeGreaterThan(0);
    expect(uploaded.height).toBeGreaterThan(0);
    expect(uploaded.bytes.byteLength).toBeGreaterThan(0);
  });
});
