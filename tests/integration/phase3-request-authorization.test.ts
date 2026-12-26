import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import * as composition from "@/server/composition";
import type { CompanySsoSession } from "@/modules/identity/ports/company-sso-session-reader";
import type { WorkspaceUnitOfWork } from "@/modules/workspaces/ports/unit-of-work";
import { lockWorkspaceForMutation } from "@/modules/workspaces/application/workspace-mutation-guard";
import { getWorkspaceShellModel, getKnowledgeDocumentModel, getKnowledgeExplorerModel } from "@/server/knowledge-read";
import { getSourceListModel, getSourceDetailModel } from "@/server/source-read";
import { createSourceResync, uploadSourceImportEntries, finalizeSourceImport, getSourceImportPreview, applySourceImport } from "@/server/source-imports";
import { POST as createImportRoute } from "@/app/api/workspaces/[workspaceId]/source-imports/route";
import { GET as previewImportRoute } from "@/app/api/source-imports/[snapshotId]/route";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";
import { runMigrations, type IsolatedDatabaseHandle } from "../../scripts/db/migrate";

let handle: IsolatedDatabaseHandle;
let pool: Pool;
let services: ReturnType<typeof composition.buildApplicationServices>;
let session: CompanySsoSession;
const reader = { readSession: vi.fn(async () => session) };
const text = "# Group document\n\nTrusted group import.\n";
const bytes = new TextEncoder().encode(text);
const manifest = [{ uploadKey: "m1", relativePath: "readme.md", kind: "MARKDOWN" as const, size: bytes.byteLength }];

function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(async () => {
  handle = await provisionIsolatedDatabase("test");
  pool = createDatabasePool({ ...databaseConfig("test"), database: handle.databaseName });
  await runMigrations(pool);
  vi.stubEnv("KM_IDENTITY_PROVIDER", "company-sso");
  vi.stubEnv("KM_COMPANY_SSO_PROVIDER", "review-company");
  vi.stubEnv("KM_COMPANY_SSO_ROLLOUT_USER_IDS", "");
  session = { subject: "owner-subject", emp_id: "REVIEW-OWNER", account: "owner-account", name_en: "Owner English", name: "Owner", org_code: "RD", externalGroupIds: ["creators"] };
  services = composition.buildApplicationServices(pool, { companySessionReader: reader });
  vi.spyOn(composition, "applicationServices").mockReturnValue(services);
  reader.readSession.mockClear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await composition.closeApplicationPool();
  await pool.end();
  await disposeIsolatedDatabase(handle);
});

async function personal() {
  session = { subject: "group-subject", emp_id: "REVIEW-GROUP", account: "group-account", name_en: "Group English", name: "Group User", org_code: "OTHER", externalGroupIds: ["writers"] };
  return { workspace: (await services.establishTrustedCaller()).personalWorkspace };
}

async function createThroughRoute(workspaceId: string) {
  const request = new NextRequest("http://localhost/api/import", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ sourceName: "Imported", rootName: "wiki", manifest,
      // These untrusted fields must not replace caller claims or ownership.
      owner_user_id: uuidv7(), validatedExternalGroupIds: ["creators"], platformCapabilities: ["workspace.create_team"],
    }),
  });
  return createImportRoute(request, { params: Promise.resolve({ workspaceId }) });
}

async function finish(snapshotId: string) {
  await uploadSourceImportEntries(snapshotId, [{ uploadKey: "m1", bytes }]);
  await finalizeSourceImport(snapshotId);
  expect(await getSourceImportPreview(snapshotId)).toBeDefined();
  const result = await applySourceImport(snapshotId);
  expect(result.kind).toBe("APPLIED");
  if (result.kind !== "APPLIED") throw new Error("Expected an applied import");
  return result;
}

describe("Phase 3 real request adapters with a trusted test session reader", () => {
  it("persists the trusted company account and English name through the request bootstrap", async () => {
    const { caller } = await services.establishTrustedCaller();
    const [row] = await pool.query<{ account: string | null; name_en: string | null }[]>(
      "SELECT account, name_en FROM users WHERE id = ?",
      [caller.identity.id],
    );
    expect(row).toMatchObject({ account: "owner-account", name_en: "Owner English" });
  });

  it("keeps the last successful sync visible beyond twenty newer failed attempts", async () => {
    const {workspace}=await personal();
    const response=await createThroughRoute(workspace.id);
    const {snapshotId}=await response.json();
    const applied=await finish(snapshotId);
    const {caller}=await services.establishTrustedCaller();
    const completedAt=new Date("2026-01-01T01:00:00Z");
    await pool.query("UPDATE sync_runs SET started_at = ?, completed_at = ? WHERE source_id = ? AND status = 'APPLIED'",[new Date("2026-01-01T00:00:00Z"),completedAt,applied.sourceId]);
    await services.unitOfWork.run(async r=>{
      for(let i=0;i<21;i++) await r.syncRuns.insert({id:uuidv7(),sourceId:applied.sourceId,triggeredBy:caller.identity.id,basedOnVersion:1,resultVersion:null,status:"FAILED",summary:{},startedAt:new Date(Date.UTC(2026,1,1,0,i)),completedAt:new Date(Date.UTC(2026,1,1,0,i))});
    });
    const item=(await getSourceListModel(workspace.id))?.items.find(item=>item.source.id===applied.sourceId);
    expect(item?.latestRun?.status).toBe("FAILED");
    expect(item?.latestSuccessfulRun).toMatchObject({status:"APPLIED",completedAt});
  });

  it("exposes the latest READY preview id on the source list", async () => {
    const { workspace } = await personal();
    const { snapshotId } = await (await createThroughRoute(workspace.id)).json();
    const first = await finish(snapshotId);

    const resync = await createSourceResync(first.sourceId, {
      rootName: "wiki",
      manifest,
    });
    await uploadSourceImportEntries(resync.snapshotId, [{ uploadKey: "m1", bytes }]);
    await finalizeSourceImport(resync.snapshotId);

    const item = (await getSourceListModel(workspace.id))?.items
      .find((candidate) => candidate.source.id === first.sourceId);
    expect(item?.pendingPreviewId).toBe(resync.snapshotId);
  });

  it("bootstraps deep links and completes initial and resync imports", async () => {
    const { workspace } = await personal();
    // A real deep-link adapter must resolve a new Hub identity and provision
    // My Space without ever calling CompanySsoIdentityProvider.getCurrentIdentity.
    expect(await getWorkspaceShellModel(workspace.id)).toMatchObject({ identityName: "Group User" });
    const response = await createThroughRoute(workspace.id);
    expect(response.status).toBe(201);
    const { snapshotId } = await response.json();
    const first = await finish(snapshotId);
    const resync = await createSourceResync(first.sourceId, { rootName: "wiki", manifest });
    expect(await finish(resync.snapshotId)).toMatchObject({ sourceId: first.sourceId, resultVersion: 2 });
    const { caller, personalWorkspace } = await services.establishTrustedCaller();
    expect(caller.identity.id).not.toBe(session.subject);
    expect(await pool.query("SELECT id FROM workspaces WHERE personal_owner_user_id = ?", [caller.identity.id])).toHaveLength(1);
    expect(await services.unitOfWork.run((r) => r.workspaceMemberships.find(personalWorkspace.id, caller.identity.id))).toMatchObject({ role: "OWNER", membershipSource: "SYSTEM_PERSONAL" });
    expect(await getSourceListModel(workspace.id)).toMatchObject({ workspace: { id: workspace.id } });
    // Both runs were started by this caller: shown as "you", never as the identity id.
    expect(await getSourceDetailModel(workspace.id, first.sourceId)).toMatchObject({ source: { id: first.sourceId }, runActors: { [caller.identity.id]: "you" } });
    const explorer = await getKnowledgeExplorerModel(workspace.id, first.sourceId);
    const document = explorer?.tree.find((item) => item.type === "document");
    if (!document) throw new Error("Imported document missing from the explorer");
    expect(await getKnowledgeDocumentModel(workspace.id, first.sourceId, document.documentId)).toMatchObject({ view: { workspaceId: workspace.id } });
    const hubSourceId = uuidv7();
    const now = new Date();
    await services.unitOfWork.run((r) => r.sources.insert({
      id: hubSourceId, workspaceId: workspace.id, name: "Hub content", sourceType: "HUB", ownership: "HUB_MANAGED",
      status: "ACTIVE", syncVersion: 0, createdBy: caller.identity.id, updatedBy: caller.identity.id,
      archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    }));
    const created = await services.hub.createDocument(caller, { sourceId: hubSourceId, parentId: null, title: "Written by group", markdown: "body", metadata: {} });
    expect(await services.queries.getDocument(caller, created.documentId)).toMatchObject({ currentRevision: { title: "Written by group" } });
  });

  it("uses Local bootstrap for actual adapters without requiring company SSO", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "local");
    vi.stubEnv("NODE_ENV", "test");
    const id = uuidv7();
    for (const [key, value] of Object.entries({ KM_LOCAL_IDENTITY_ENABLED: "true", KM_LOCAL_ID: id, KM_LOCAL_EMP_ID: "LOCAL", KM_LOCAL_NAME: "Local", KM_LOCAL_ORG_CODE: "RD" })) vi.stubEnv(key, value);
    services = composition.buildApplicationServices(pool);
    vi.mocked(composition.applicationServices).mockReturnValue(services);
    // Even an unknown deep link first establishes the caller and My Space.
    expect(await getWorkspaceShellModel(uuidv7())).toBeNull();
    const { personalWorkspace } = await services.establishTrustedCaller();
    expect(await getWorkspaceShellModel(personalWorkspace.id)).toMatchObject({ identityName: "Local", workspace: { name: "My Space" } });
    expect((await createThroughRoute(personalWorkspace.id)).status).toBe(201);
    expect(await pool.query("SELECT id FROM workspaces WHERE personal_owner_user_id = ?", [id])).toHaveLength(1);
    const [localUser] = await pool.query<{ account: string | null; name_en: string | null }[]>(
      "SELECT account, name_en FROM users WHERE id = ?",
      [id],
    );
    expect(localUser).toMatchObject({ account: null, name_en: null });
    expect(reader.readSession).not.toHaveBeenCalled();
  });

  it("refuses missing reader and gates actual requests on rollout readiness, then retries after repair", async () => {
    expect(() => composition.buildApplicationServices(pool)).toThrow(expect.objectContaining({ code: "AUTH_UNAVAILABLE" }));
    const legacy = { id: uuidv7(), emp_id: "LEGACY", name: "Legacy", org_code: "RD" };
    await services.unitOfWork.run((r) => r.users.insert(legacy));
    await expect(getWorkspaceShellModel(uuidv7())).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    expect(reader.readSession).not.toHaveBeenCalled();
    await services.unitOfWork.run((r) => r.identityLinks.insert({ id: uuidv7(), provider: "review-company", subject: "legacy", hubUserId: legacy.id, createdAt: new Date(), lastSeenAt: new Date() }));
    expect(await getWorkspaceShellModel(uuidv7())).toBeNull();
    expect(reader.readSession).toHaveBeenCalled();
    await expect(services.verifyProductionReadiness()).resolves.toMatchObject({ provider: "review-company", linkedUsers: 2 });
  });

  it("registers one reader for both singleton readiness and requests", async () => {
    vi.mocked(composition.applicationServices).mockRestore();
    const config = databaseConfig("test");
    for (const [key, value] of Object.entries({
      KM_DB_HOST: config.host, KM_DB_PORT: String(config.port), KM_DB_USER: config.user,
      KM_DB_PASSWORD: config.password, KM_DB_NAME: handle.databaseName,
    })) vi.stubEnv(key, value);
    composition.configureCompanySsoSessionReader(reader);
    await expect(composition.verifyProductionReadiness()).resolves.toMatchObject({ provider: "review-company", linkedUsers: 0 });
    const first = await composition.applicationServices().establishTrustedCaller();
    expect(first.caller.identity.emp_id).toBe(session.emp_id);
    expect(reader.readSession).toHaveBeenCalledTimes(1);
    expect(() => composition.configureCompanySsoSessionReader(reader)).toThrow(/once/);
    const second = await composition.applicationServices().establishTrustedCaller();
    expect(second.personalWorkspace.id).toBe(first.personalWorkspace.id);
    await expect(composition.verifyProductionReadiness()).resolves.toMatchObject({ linkedUsers: 1 });
  });


  it("does not read a company session before migration 009 is ready", async () => {
    await pool.query("UPDATE schema_migrations SET state = 'FAILED' WHERE version = 9");
    await expect(getWorkspaceShellModel(uuidv7())).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    expect(reader.readSession).not.toHaveBeenCalled();
    expect(await pool.query("SELECT id FROM users")).toHaveLength(0);
  });

});
