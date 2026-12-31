import sharp from "sharp";
import { expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { runMigrations } from "../../scripts/db/migrate";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";

it("upgrades 039 to 042 keeping renamed Notes, an old AGENT_DOCUMENTS source and 041 task-search rows, then stores and revokes real image bytes", async () => {
  const handle = await provisionIsolatedDatabase("test");
  const pool = createDatabasePool({ ...databaseConfig("test"), database: handle.databaseName });
  try {
    await runMigrations(pool, migrations, { to: 39 });
    const uow = new MariaDbUnitOfWork(pool);
    const id = uuidv7();
    const caller = callerFromIdentity({ id, emp_id: "UPGRADE-" + id, name: "Upgrade Owner", org_code: "UPGRADE" });
    await uow.run((r) => r.users.upsertIdentity(caller.identity));
    const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(id);
    const notesId = uuidv7();
    const agentId = uuidv7();
    await uow.run(async (r) => {
      const now = new Date();
      await r.sources.insert({
        id: notesId, name: "Renamed notes", workspaceId: workspace.id, sourceType: "HUB", ownership: "HUB_MANAGED",
        status: "ACTIVE", syncVersion: 0, createdBy: id, updatedBy: id, archivedBy: null, archivedAt: null,
        createdAt: new Date(now.getTime() - 1000), updatedAt: now,
      });
      await r.sources.insert({
        id: agentId, name: "Agent Documents", workspaceId: workspace.id, sourceType: "HUB", ownership: "HUB_MANAGED",
        sourceRole: "AGENT_DOCUMENTS", status: "ACTIVE", syncVersion: 0, createdBy: id, updatedBy: id,
        archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
    });

    await runMigrations(pool, migrations, { to: 40 });
    const sources = await uow.run((r) => r.sourcePolicy.listByWorkspaceId(workspace.id));
    expect(sources).toHaveLength(2);
    expect(sources.find((source) => source.id === notesId)).toMatchObject({ name: "Renamed notes", sourceRole: "NOTES" });
    expect(sources.find((source) => source.id === agentId)).toMatchObject({ name: "Agent Documents", sourceRole: "AGENT_DOCUMENTS" });
    expect(await ensureDefaultHubSource(uow, caller, workspace.id)).toBe(notesId);

    // Migration 041 must keep existing task-search projections for earlier agents.
    const bindingId = uuidv7();
    const taskResultId = uuidv7();
    await pool.query(
      "INSERT INTO task_export_bindings (id, owner_user_id, workspace_id, label) VALUES (?, ?, ?, 'Upgrade fixture')",
      [bindingId, id, workspace.id],
    );
    await pool.query(
      "INSERT INTO task_results (id, binding_id, task_id) VALUES (?, ?, 'upgrade-task')",
      [taskResultId, bindingId],
    );
    await pool.query(
      `INSERT INTO task_result_search
         (task_result_id, revision_no, completed_at_epoch_ms, agent, verification_status, title, summary, search_body)
       VALUES (?, 1, 0, 'claude-code', 'passed', 'Before upgrade', 'Before upgrade', 'Before upgrade')`,
      [taskResultId],
    );
    await runMigrations(pool, migrations);
    const taskSearch = await pool.query<{ task_result_id: string; agent: string }[]>(
      "SELECT task_result_id, agent FROM task_result_search",
    );
    expect(taskSearch.map((row) => ({ taskResultId: row.task_result_id, agent: row.agent }))).toEqual([
      { taskResultId, agent: "claude-code" },
    ]);

    const bytes = await sharp({ create: { width: 32, height: 16, channels: 3, background: "#127753" } }).webp().toBuffer();
    const images = new NoteImageService(uow);
    const uploaded = await images.upload(caller, { workspaceId: workspace.id }, async () => ({ bytes, width: 32, height: 16 }));
    const [blob] = await pool.query<{ data: Buffer; uploaded_by: string }[]>(
      "SELECT b.data, a.uploaded_by FROM knowledge_asset_blobs b JOIN knowledge_assets a ON a.id = b.asset_id WHERE a.id = ?",
      [uploaded.id],
    );
    expect(blob.uploaded_by).toBe(caller.identity.id);
    expect(Buffer.from(blob.data)).toEqual(bytes);
    expect(Buffer.from(await images.read(caller, uploaded.id))).toEqual(bytes);

    const hub = new HubKnowledgeCommandServiceImpl(uow);
    const shares = new DocumentShareService(uow, new RandomShareTokenIssuer());
    const doc = await hub.createDocument(caller, {
      sourceId: notesId, parentId: null, title: "Restored image", markdown: `![Synthetic](${uploaded.url})`, metadata: {},
    });
    const link = await shares.create(caller, { documentId: doc.documentId });
    const token = link.path.slice(3);
    expect(Buffer.from(await shares.readSharedImage(token, uploaded.id))).toEqual(bytes);
    await shares.revoke(caller, link.id);
    await expect(shares.readSharedImage(token, uploaded.id)).rejects.toMatchObject({ code: "SHARE_LINK_NOT_FOUND" });
    expect(Buffer.from(await images.read(caller, uploaded.id))).toEqual(bytes);
  } finally {
    await pool.end();
    await disposeIsolatedDatabase(handle);
  }
});
