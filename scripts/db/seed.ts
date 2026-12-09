import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { contentFingerprint } from "@/modules/knowledge/domain/content";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import type { SourceRepositories } from "@/modules/sources/ports/unit-of-work";
import { localIdentityConfig } from "@/server/config";
import { createTeamWorkspaceInsert } from "@/modules/workspaces/domain/workspace";
import { reindexDocumentLinks } from "./reindex-document-links";
import { createDirectMembership } from "@/modules/workspaces/domain/workspace-membership";

export const DEV_FIXTURE_IDS = {
  workspace: "0199f000-0000-7000-8000-000000000001",
  source: "0199f000-0000-7000-8000-000000000101",
  folder: "0199f000-0000-7000-8000-000000000201",
};

/** Task 9 read-only browser fixtures: Query Master + SWFP plus a no-membership workspace for direct-URL denial checks, and an empty (member, no sources) workspace for authoring E2E. */
export const BROWSER_FIXTURE_IDS = {
  queryMasterWorkspace: "0199f100-0000-7000-8000-000000000001",
  swfpWorkspace: "0199f100-0000-7000-8000-000000000002",
  restrictedWorkspace: "0199f100-0000-7000-8000-000000000003",
  emptyWorkspace: "0199f100-0000-7000-8000-000000000004",
  obsidianWikiSource: "0199f100-0000-7000-8000-000000000101",
  swfpSource: "0199f100-0000-7000-8000-000000000102",
  restrictedSource: "0199f100-0000-7000-8000-000000000103",
  archivedWikiSource: "0199f100-0000-7000-8000-000000000104",
  sourceManagedSource: "0199f100-0000-7000-8000-000000000105",
  secretDocument: "0199f100-0000-7000-8000-000000000201",
  secretRevision: "0199f100-0000-7000-8000-000000000202",
  secretNode: "0199f100-0000-7000-8000-000000000203",
  archivedActiveDocument: "0199f100-0000-7000-8000-000000000204",
  archivedActiveRevision: "0199f100-0000-7000-8000-000000000205",
  archivedActiveNode: "0199f100-0000-7000-8000-000000000206",
  searchDocument: "0199f100-0000-7000-8000-000000000207",
  searchRevision: "0199f100-0000-7000-8000-000000000208",
  searchNode: "0199f100-0000-7000-8000-000000000209",
  sourceManagedDocument: "0199f100-0000-7000-8000-000000000210",
  sourceManagedRevision: "0199f100-0000-7000-8000-000000000211",
  sourceManagedNode: "0199f100-0000-7000-8000-000000000212",
};

/** Mirrored literally in tests/e2e/knowledge-browser.spec.ts (Playwright cannot resolve `@/` aliases). */
export const BROWSER_FIXTURES = {
  architectureTitle: "Architecture",
  architectureBodyV1: "The Query Master architecture notes, first revision.",
  architectureBodyV2: "The Query Master architecture notes, second revision.",
  runbooksTitle: "Runbooks",
  runbooksBody: "Team runbooks for Query Master operations.",
  retiredTitle: "Retired Notes",
  retiredBody: "Deprecated notes kept for history.",
  swfpTitle: "SWFP Onboarding",
  swfpBody: "Onboarding notes for the SWFP workspace.",
  secretTitle: "Restricted Secret Plan",
  secretBody: "restricted-secret-body-9f31",
  archivedSourceName: "Retired Wiki",
  archivedActiveTitle: "Still Readable",
  archivedActiveBody: "Active notes inside an archived source stay readable with the archived flag.",
  searchTitle: "請假流程 SWFP Leave Policy",
  searchBody: "員工請假流程：先在系統送出申請，主管簽核後生效。Employee leave requests need manager approval.",
  sourceManagedSourceName: "Vendor Compliance Vault",
  sourceManagedTitle: "Compliance Policy",
  sourceManagedBody: "Source-managed content synced from an external folder; the hub cannot edit it.",
};

async function ensureWorkspace(repositories: SourceRepositories, id: string, name: string, createdBy: string, now: Date): Promise<void> {
  if (!(await repositories.workspaces.findById(id))) {
    await repositories.workspaces.insert(createTeamWorkspaceInsert({ id, name, createdBy, now }));
  }
}

async function ensureSource(repositories: SourceRepositories, options: { id: string; name: string; workspaceId: string; createdBy: string; now: Date }): Promise<void> {
  if (!(await repositories.sources.findById(options.id))) {
    await repositories.sources.insert({
      id: options.id, name: options.name, workspaceId: options.workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0,
      createdBy: options.createdBy, updatedBy: options.createdBy, archivedBy: null, archivedAt: null, createdAt: options.now, updatedAt: options.now,
    });
  }
}

async function seedBrowserFixtures(pool: ReturnType<typeof createDatabasePool>, identity: UserIdentity): Promise<void> {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  const now = new Date();
  await unitOfWork.run(async (repositories) => {
    await repositories.users.upsertIdentity(identity);
    await ensureWorkspace(repositories, BROWSER_FIXTURE_IDS.queryMasterWorkspace, "Query Master", identity.id, now);
    await ensureWorkspace(repositories, BROWSER_FIXTURE_IDS.swfpWorkspace, "SWFP", identity.id, now);
    await ensureWorkspace(repositories, BROWSER_FIXTURE_IDS.restrictedWorkspace, "Restricted Vault", identity.id, now);
    await ensureWorkspace(repositories, BROWSER_FIXTURE_IDS.emptyWorkspace, "Empty Workspace", identity.id, now);
    for (const workspaceId of [BROWSER_FIXTURE_IDS.queryMasterWorkspace, BROWSER_FIXTURE_IDS.swfpWorkspace, BROWSER_FIXTURE_IDS.emptyWorkspace]) {
      if (!(await repositories.workspaceMemberships.find(workspaceId, identity.id))) {
        await repositories.workspaceMemberships.insert(createDirectMembership({ workspaceId, userId: identity.id, role: "OWNER", createdBy: identity.id, now }));
      }
    }
    await ensureSource(repositories, { id: BROWSER_FIXTURE_IDS.obsidianWikiSource, name: "Obsidian Wiki", workspaceId: BROWSER_FIXTURE_IDS.queryMasterWorkspace, createdBy: identity.id, now });
    await ensureSource(repositories, { id: BROWSER_FIXTURE_IDS.swfpSource, name: "SWFP Handbook", workspaceId: BROWSER_FIXTURE_IDS.swfpWorkspace, createdBy: identity.id, now });
    await ensureSource(repositories, { id: BROWSER_FIXTURE_IDS.restrictedSource, name: "Restricted Vault", workspaceId: BROWSER_FIXTURE_IDS.restrictedWorkspace, createdBy: identity.id, now });
    if (!(await repositories.documents.findById(BROWSER_FIXTURE_IDS.secretDocument))) {
      const content = { title: BROWSER_FIXTURES.secretTitle, markdown: BROWSER_FIXTURES.secretBody, metadata: {} };
      await repositories.documents.insertDraft({
        id: BROWSER_FIXTURE_IDS.secretDocument, sourceId: BROWSER_FIXTURE_IDS.restrictedSource, currentRevisionId: null,
        status: "ACTIVE", createdBy: identity.id, updatedBy: identity.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
      await repositories.revisions.insert({
        id: BROWSER_FIXTURE_IDS.secretRevision, documentId: BROWSER_FIXTURE_IDS.secretDocument, revisionNo: 1,
        ...content, contentHash: contentFingerprint(content), createdBy: identity.id, createdAt: now,
      });
      await repositories.documents.setCurrentRevision(BROWSER_FIXTURE_IDS.secretDocument, BROWSER_FIXTURE_IDS.secretRevision, identity.id);
      await repositories.tree.insert({
        id: BROWSER_FIXTURE_IDS.secretNode, sourceId: BROWSER_FIXTURE_IDS.restrictedSource, parentId: null,
        nodeType: "DOCUMENT", name: null, documentId: BROWSER_FIXTURE_IDS.secretDocument, position: 0,
        status: "ACTIVE", updatedBy: identity.id, archivedBy: null, archivedAt: null,
      });
      await repositories.documents.assertComplete(BROWSER_FIXTURE_IDS.secretDocument);
    }
  });
  const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
  const caller = callerFromIdentity(identity);
  // Must run before the search fixture below: it gates on an empty tree to detect a first-ever seed,
  // so anything else inserted into this source's tree first would make that check always false.
  const treeCount = await unitOfWork.run((repositories) => repositories.tree.listBySource(BROWSER_FIXTURE_IDS.obsidianWikiSource));
  if (treeCount.length === 0) {
    const architecture = await hub.createDocument(caller, {
      sourceId: BROWSER_FIXTURE_IDS.obsidianWikiSource, parentId: null,
      title: BROWSER_FIXTURES.architectureTitle, markdown: BROWSER_FIXTURES.architectureBodyV1, metadata: {},
    });
    await hub.createRevision(caller, {
      documentId: architecture.documentId, expectedCurrentRevisionId: architecture.revisionId,
      title: BROWSER_FIXTURES.architectureTitle, markdown: BROWSER_FIXTURES.architectureBodyV2, metadata: {},
    });
    await hub.createDocument(caller, {
      sourceId: BROWSER_FIXTURE_IDS.obsidianWikiSource, parentId: null,
      title: BROWSER_FIXTURES.runbooksTitle, markdown: BROWSER_FIXTURES.runbooksBody, metadata: {},
    });
    const retired = await hub.createDocument(caller, {
      sourceId: BROWSER_FIXTURE_IDS.obsidianWikiSource, parentId: null,
      title: BROWSER_FIXTURES.retiredTitle, markdown: BROWSER_FIXTURES.retiredBody, metadata: {},
    });
    await hub.archiveDocument(caller, retired.documentId);
  }
  await unitOfWork.run(async (repositories) => {
    if (!(await repositories.documents.findById(BROWSER_FIXTURE_IDS.searchDocument))) {
      const content = { title: BROWSER_FIXTURES.searchTitle, markdown: BROWSER_FIXTURES.searchBody, metadata: {} };
      await repositories.documents.insertDraft({
        id: BROWSER_FIXTURE_IDS.searchDocument, sourceId: BROWSER_FIXTURE_IDS.obsidianWikiSource, currentRevisionId: null,
        status: "ACTIVE", createdBy: identity.id, updatedBy: identity.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
      await repositories.revisions.insert({
        id: BROWSER_FIXTURE_IDS.searchRevision, documentId: BROWSER_FIXTURE_IDS.searchDocument, revisionNo: 1,
        ...content, contentHash: contentFingerprint(content), createdBy: identity.id, createdAt: now,
      });
      await repositories.documents.setCurrentRevision(BROWSER_FIXTURE_IDS.searchDocument, BROWSER_FIXTURE_IDS.searchRevision, identity.id);
      await repositories.tree.insert({
        id: BROWSER_FIXTURE_IDS.searchNode, sourceId: BROWSER_FIXTURE_IDS.obsidianWikiSource, parentId: null,
        nodeType: "DOCUMENT", name: null, documentId: BROWSER_FIXTURE_IDS.searchDocument, position: 1,
        status: "ACTIVE", updatedBy: identity.id, archivedBy: null, archivedAt: null,
      });
      await repositories.documents.assertComplete(BROWSER_FIXTURE_IDS.searchDocument);
    }
  });
  const swfpTree = await unitOfWork.run((repositories) => repositories.tree.listBySource(BROWSER_FIXTURE_IDS.swfpSource));
  if (swfpTree.length === 0) {
    await hub.createDocument(caller, {
      sourceId: BROWSER_FIXTURE_IDS.swfpSource, parentId: null,
      title: BROWSER_FIXTURES.swfpTitle, markdown: BROWSER_FIXTURES.swfpBody, metadata: {},
    });
  }
  // Archived Source + ACTIVE child doc stays readable only with includeArchived=true.
  await unitOfWork.run(async (repositories) => {
    const existing = await repositories.sources.findById(BROWSER_FIXTURE_IDS.archivedWikiSource);
    if (!existing) {
      await repositories.sources.insert({
        id: BROWSER_FIXTURE_IDS.archivedWikiSource, name: BROWSER_FIXTURES.archivedSourceName,
        workspaceId: BROWSER_FIXTURE_IDS.queryMasterWorkspace, sourceType: "HUB", ownership: "HUB_MANAGED",
        status: "ARCHIVED", syncVersion: 0, createdBy: identity.id, updatedBy: identity.id,
        archivedBy: identity.id, archivedAt: now, createdAt: now, updatedAt: now,
      });
    } else if (existing.status !== "ARCHIVED") {
      await repositories.sources.updateStatus(BROWSER_FIXTURE_IDS.archivedWikiSource, "ARCHIVED", identity.id);
    }
    if (!(await repositories.documents.findById(BROWSER_FIXTURE_IDS.archivedActiveDocument))) {
      const content = { title: BROWSER_FIXTURES.archivedActiveTitle, markdown: BROWSER_FIXTURES.archivedActiveBody, metadata: {} };
      await repositories.documents.insertDraft({
        id: BROWSER_FIXTURE_IDS.archivedActiveDocument, sourceId: BROWSER_FIXTURE_IDS.archivedWikiSource, currentRevisionId: null,
        status: "ACTIVE", createdBy: identity.id, updatedBy: identity.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
      await repositories.revisions.insert({
        id: BROWSER_FIXTURE_IDS.archivedActiveRevision, documentId: BROWSER_FIXTURE_IDS.archivedActiveDocument, revisionNo: 1,
        ...content, contentHash: contentFingerprint(content), createdBy: identity.id, createdAt: now,
      });
      await repositories.documents.setCurrentRevision(BROWSER_FIXTURE_IDS.archivedActiveDocument, BROWSER_FIXTURE_IDS.archivedActiveRevision, identity.id);
      await repositories.tree.insert({
        id: BROWSER_FIXTURE_IDS.archivedActiveNode, sourceId: BROWSER_FIXTURE_IDS.archivedWikiSource, parentId: null,
        nodeType: "DOCUMENT", name: null, documentId: BROWSER_FIXTURE_IDS.archivedActiveDocument, position: 0,
        status: "ACTIVE", updatedBy: identity.id, archivedBy: null, archivedAt: null,
      });
      await repositories.documents.assertComplete(BROWSER_FIXTURE_IDS.archivedActiveDocument);
    }
  });
  // SOURCE_MANAGED fixture proving Edit never appears on source-managed content.
  // Runs after the empty-tree check above (see the hazard comment near treeCount), in its own
  // unit of work, so it cannot interfere with the "is this a brand-new database" detection.
  // Named to sort AFTER "Obsidian Wiki" so it never becomes getDefaultKnowledgeTarget's pick for
  // queryMasterWorkspace; tests/e2e/phase5-authoring.spec.ts navigates to it by explicit URL instead.
  await unitOfWork.run(async (repositories) => {
    if (!(await repositories.sources.findById(BROWSER_FIXTURE_IDS.sourceManagedSource))) {
      await repositories.sources.insert({
        id: BROWSER_FIXTURE_IDS.sourceManagedSource, name: BROWSER_FIXTURES.sourceManagedSourceName,
        workspaceId: BROWSER_FIXTURE_IDS.queryMasterWorkspace, sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED",
        status: "ACTIVE", syncVersion: 0, createdBy: identity.id, updatedBy: identity.id,
        archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
    }
    if (!(await repositories.documents.findById(BROWSER_FIXTURE_IDS.sourceManagedDocument))) {
      const content = { title: BROWSER_FIXTURES.sourceManagedTitle, markdown: BROWSER_FIXTURES.sourceManagedBody, metadata: {} };
      await repositories.documents.insertDraft({
        id: BROWSER_FIXTURE_IDS.sourceManagedDocument, sourceId: BROWSER_FIXTURE_IDS.sourceManagedSource, currentRevisionId: null,
        status: "ACTIVE", createdBy: identity.id, updatedBy: identity.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
      });
      await repositories.revisions.insert({
        id: BROWSER_FIXTURE_IDS.sourceManagedRevision, documentId: BROWSER_FIXTURE_IDS.sourceManagedDocument, revisionNo: 1,
        ...content, contentHash: contentFingerprint(content), createdBy: identity.id, createdAt: now,
      });
      await repositories.documents.setCurrentRevision(BROWSER_FIXTURE_IDS.sourceManagedDocument, BROWSER_FIXTURE_IDS.sourceManagedRevision, identity.id);
      await repositories.tree.insert({
        id: BROWSER_FIXTURE_IDS.sourceManagedNode, sourceId: BROWSER_FIXTURE_IDS.sourceManagedSource, parentId: null,
        nodeType: "DOCUMENT", name: null, documentId: BROWSER_FIXTURE_IDS.sourceManagedDocument, position: 0,
        status: "ACTIVE", updatedBy: identity.id, archivedBy: null, archivedAt: null,
      });
      await repositories.documents.assertComplete(BROWSER_FIXTURE_IDS.sourceManagedDocument);
    }
  });
}

export async function seedDevelopmentDatabase(): Promise<void> {
  const pool = createDatabasePool(databaseConfig("dev"));
  try {
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const identity = localIdentityConfig();
    await unitOfWork.run(async (repositories) => {
      await repositories.users.upsertIdentity(identity);
      const now = new Date();
      const workspace = await repositories.workspaces.findById(DEV_FIXTURE_IDS.workspace);
      if (!workspace) await repositories.workspaces.insert(createTeamWorkspaceInsert({ id: DEV_FIXTURE_IDS.workspace, name: "Local Knowledge", createdBy: identity.id, now }));
      if (!(await repositories.workspaceMemberships.find(DEV_FIXTURE_IDS.workspace, identity.id))) await repositories.workspaceMemberships.insert(createDirectMembership({ workspaceId: DEV_FIXTURE_IDS.workspace, userId: identity.id, role: "OWNER", createdBy: identity.id, now }));
      const existing = await repositories.sources.findById(DEV_FIXTURE_IDS.source);
      if (!existing) {
        await repositories.sources.insert({
          id: DEV_FIXTURE_IDS.source, name: "Local Hub", workspaceId: DEV_FIXTURE_IDS.workspace, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0,
          createdBy: identity.id, updatedBy: identity.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
        });
      }
      const folder = await repositories.tree.findById(DEV_FIXTURE_IDS.folder);
      if (!folder) await repositories.tree.insert({ id: DEV_FIXTURE_IDS.folder, sourceId: DEV_FIXTURE_IDS.source, parentId: null, nodeType: "FOLDER", name: "Getting Started", documentId: null, position: 0, status: "ACTIVE", updatedBy: identity.id, archivedBy: null, archivedAt: null });
    });
    await seedBrowserFixtures(pool, identity);
    // Some fixtures are inserted directly rather than through the command
    // service, so they carry no link index row; this brings every one up to date.
    const links = await reindexDocumentLinks(pool);
    if (links.failed > 0) throw new Error(`Seed: ${links.failed} document(s) could not be link-indexed.`);
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seedDevelopmentDatabase().then(() => console.log("Development fixtures are ready.")).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
