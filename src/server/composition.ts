import { AccountDeletionService } from "@/modules/identity/application/account-deletion-service";
import { MariaDbAccountDeletionStore } from "@/infrastructure/database/mariadb/repositories/account-deletion";
import { SavedShareService } from "@/modules/knowledge/application/saved-share-service";
import { FeedbackReportService } from "@/modules/personal/application/feedback-report-service";
import { FeedbackReportQueryService } from "@/modules/personal/application/feedback-report-query-service";
import { MariaDbFeedbackReportStore } from "@/infrastructure/database/mariadb/repositories/feedback-reports";
import { cache } from "react";
import { AgentDocumentService } from "@/modules/knowledge/application/agent-document-service";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { AuthUnavailableError } from "@/modules/identity/domain/identity-session-errors";
import { DomainError } from "@/shared/domain/errors";
import { reviewWritesEnabled } from "./config";
import { UpdatesReadService } from "@/modules/personal/application/updates-read-service";
import { PersonalPreferencesService } from "@/modules/personal/application/personal-preferences-service";
import { PersonalProfileService } from "@/modules/personal/application/personal-profile-service";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { GetImportScopeService } from "@/modules/sources/application/get-import-scope";
import {GetSourceHealthService} from "@/modules/sources/application/get-source-health";
import { ListFolderUpdatesService } from "@/modules/personal/application/list-folder-updates";
import { GetSyncRunDetailService } from "@/modules/sources/application/get-sync-run-detail";
import { GetFolderImportDiffService } from "@/modules/sources/application/get-folder-import-diff";
import { DocumentReadProgressService } from "@/modules/personal/application/document-read-progress-service";
import { PersonalService } from "@/modules/personal/application/personal-service";
import { MariaDbPersonalStore } from "@/infrastructure/database/mariadb/repositories/personal-items";
import { WorkspaceAccessService } from "./workspace-access";
import type { Pool } from "mariadb";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { KnowledgeSearchService } from "@/modules/knowledge/application/knowledge-search-service";
import { KnowledgeLinkServiceImpl } from "@/modules/knowledge/application/knowledge-link-service";
import { TitleLinkService } from "@/modules/knowledge/application/title-link-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { AbandonFolderImportService } from "@/modules/sources/application/abandon-folder-import";
import { ApplyFolderImportService } from "@/modules/sources/application/apply-folder-import";
import { ImportMemoryBudget } from "@/modules/sources/application/import-memory-budget";
import { CreateFolderImportService } from "@/modules/sources/application/create-folder-import";
import { CleanupFolderImportsService } from "@/modules/sources/application/cleanup-folder-imports";
import { FinalizeFolderImportService } from "@/modules/sources/application/finalize-folder-import";
import { GetFolderImportPreviewService } from "@/modules/sources/application/get-folder-import-preview";
import { UploadFolderImportEntriesService } from "@/modules/sources/application/upload-folder-import-entries";
import { SourceApplicationService } from "@/modules/sources/application/source-version-guard";
import { NoteImageService } from "@/modules/sources/application/note-image-service";
import { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import {
  assertProductionReadiness,
  type ProductionReadinessSummary,
} from "@/modules/workspaces/application/workspace-readiness";
import type { CompanySsoSessionReader } from "@/modules/identity/ports/company-sso-session-reader";
import { companySsoProviderName, companySsoRolloutHubUserIds, identityProviderKind } from "./config";
import { HubIdentityResolver } from "@/modules/identity/application/hub-identity-resolver";
import { establishTrustedCaller as establishTrustedCallerWith } from "@/server/trusted-caller";
import { MariaDbTaskKnowledgeUnitOfWork } from "@/infrastructure/database/mariadb/task-knowledge-transaction";
import { AgentReadAccessService } from "@/modules/task-knowledge/application/agent-read-access";
import { ManageExportBindingService } from "@/modules/task-knowledge/application/manage-export-binding";
import { TaskLifecycleService } from "@/modules/task-knowledge/application/manage-task-lifecycle";
import { TaskResultReadService } from "@/modules/task-knowledge/application/read-task-results";
import { IngestTaskResultService } from "@/modules/task-knowledge/application/ingest-task-result";
import { importRuntimeConfig } from "@/server/import-config";
import { createIdentityProvider } from "@/server/identity-provider-factory";
import { closeDatabasePool, getDatabasePool } from "./database-pool";
import { readerLinks } from "./reader-markdown";

let services: ReturnType<typeof buildApplicationServices> | undefined;
let companySessionReader: CompanySsoSessionReader | undefined;

/** Startup-only dependency registration; never accepts browser identity data. */
export function configureCompanySsoSessionReader(reader: CompanySsoSessionReader): void {
  if (services || companySessionReader) {
    throw new Error("Configure the Company SSO session reader once, before application services are created.");
  }
  companySessionReader = reader;
}

/**
 * The shared pool for infrastructure checks (health) that need no identity.
 * Application code keeps going through the composition root.
 */
export { getDatabasePool };

export function buildApplicationServices(databasePool: Pool, options: {
  companySessionReader?: CompanySsoSessionReader;
} = {}) {
  const unitOfWork = new MariaDbUnitOfWork(databasePool);
  const taskKnowledgeUnitOfWork = new MariaDbTaskKnowledgeUnitOfWork(databasePool);
  const identityProvider = createIdentityProvider(options);
  const providerKind = identityProviderKind();
  const providerName = companySsoProviderName();
  const sessionReaderConfigured = options.companySessionReader !== undefined;
  const hub = new HubKnowledgeCommandServiceImpl(unitOfWork);
  const queries = new KnowledgeQueryServiceImpl(unitOfWork);
  const links = new KnowledgeLinkServiceImpl(unitOfWork, { linksOf: readerLinks });
  const titleLinks = new TitleLinkService(unitOfWork, hub);
  const documentReadProgress = new DocumentReadProgressService(unitOfWork, queries);
  const personalStore = new MariaDbPersonalStore(databasePool);
  const personalPreferences = new PersonalPreferencesService(personalStore, unitOfWork);
  const personal = new PersonalService(personalStore, queries, unitOfWork);
  const reviews = new DocumentReviewService(unitOfWork, undefined, reviewWritesEnabled);
  const savedShares = new SavedShareService(unitOfWork);
  const feedbackReportStore = new MariaDbFeedbackReportStore(databasePool);
  const feedbackReports = new FeedbackReportService(feedbackReportStore);
  const feedbackIssues = new FeedbackReportQueryService(feedbackReportStore);
  const shares = new DocumentShareService(unitOfWork, new RandomShareTokenIssuer());
  const sources = new SourceApplicationService(unitOfWork);
  const workspaceAccess = new WorkspaceAccessService(unitOfWork);
  const workspaces = new WorkspaceQueryService(unitOfWork);
  const search = new KnowledgeSearchService(unitOfWork, workspaces);
  const resolver = new HubIdentityResolver(unitOfWork);
  const personalWorkspaces = new PersonalWorkspaceService(unitOfWork);
  const verifyReadiness = (rolloutHubUserIds = companySsoRolloutHubUserIds()): Promise<ProductionReadinessSummary> =>
    assertProductionReadiness({
      query: async <T>(sql: string, params?: unknown[]): Promise<T> => databasePool.query(sql, params) as Promise<T>,
      identityProviderKind: providerKind,
      companySsoProvider: providerName,
      companySessionReaderConfigured: sessionReaderConfigured,
      rolloutHubUserIds,
    });
  let readiness: Promise<ProductionReadinessSummary> | undefined;
  // The layouts and the page share one identity per server render. Each
  // service call still checks policy independently. Outside a render
  // (route handlers, scripts, tests) React calls straight through.
  const establishTrustedCaller = cache(async () => {
    // Company traffic cannot bypass the startup gate. Cache success for this
    // service instance; a failed cutover check can be retried after repair.
    if (providerKind === "company-sso") {
      readiness ??= verifyReadiness().catch((error: unknown) => {
        readiness = undefined;
        console.error("Company SSO readiness check failed.", error instanceof DomainError ? error.code : error instanceof Error ? error.name : "UnknownError");
        throw new AuthUnavailableError({ cause: error });
      });
      await readiness;
    }
    const trusted = await establishTrustedCallerWith({
      provider: identityProvider,
      resolver,
      personalWorkspaces,
      unitOfWork,
      providerKind,
    });
    trusted.caller.personalWorkspaceOnly = trusted.personalWorkspace.id;
    return trusted;
  });
  const importConfig = importRuntimeConfig();
  // One budget for both phases, sized to one import at the Markdown limit (import-memory-budget.ts).
  // ponytail: `next dev` HMR builds a fresh one per reload; harmless outside dev.
  const memoryBudget = new ImportMemoryBudget(importConfig.limits.maxMarkdownTotalBytes);
  const imports = {
    abandon: new AbandonFolderImportService(unitOfWork),
    create: new CreateFolderImportService(unitOfWork, { limits: importConfig.limits, buildingTtlMs: importConfig.buildingTtlMs }),
    upload: new UploadFolderImportEntriesService(unitOfWork, { limits: importConfig.limits }),
    finalize: new FinalizeFolderImportService(unitOfWork, { limits: importConfig.limits, readyTtlMs: importConfig.readyTtlMs, memoryBudget }),
    preview: new GetFolderImportPreviewService(unitOfWork),
    diff: new GetFolderImportDiffService(unitOfWork),
    apply: new ApplyFolderImportService(unitOfWork, { memoryBudget }),
    cleanup: new CleanupFolderImportsService(unitOfWork),
  };
  return {
    accountDeletion: new AccountDeletionService(new MariaDbAccountDeletionStore(databasePool), providerKind === "google"),
    taskExportBindings: new ManageExportBindingService(taskKnowledgeUnitOfWork),
    taskResults: new TaskResultReadService(taskKnowledgeUnitOfWork),
    taskLifecycle: new TaskLifecycleService(taskKnowledgeUnitOfWork),
    personalProfile: new PersonalProfileService(unitOfWork),
    images: new NoteImageService(unitOfWork),
    agentContext: new AgentContextService(unitOfWork),
    agentDocuments: new AgentDocumentService(unitOfWork),
    importScope: new GetImportScopeService(unitOfWork), sourceHealth:new GetSourceHealthService(unitOfWork), folderUpdates:new ListFolderUpdatesService(unitOfWork, personalStore), updatesRead: new UpdatesReadService(personalPreferences), syncReading: new GetSyncRunDetailService(unitOfWork), documentReadProgress, personal, personalPreferences, feedbackReports, feedbackIssues, workspaceAccess, reviewReadAvailable: true, verifyProductionReadiness: verifyReadiness, identityProvider, unitOfWork, resolver, personalWorkspaces, establishTrustedCaller, hub, queries, links, titleLinks, shares, savedShares, reviews, sources, workspaces, search, imports };
}

export function applicationServices() {
  services ??= buildApplicationServices(getDatabasePool(), { companySessionReader });
  return services;
}

/**
 * The `/s/:token` entry (share-link spec §6.1). It deliberately bypasses
 * applicationServices(): building those constructs the identity provider,
 * which throws when Company SSO has no session reader, and the reader of a
 * share link has no identity at all. Only the unit of work is needed.
 */
export function shareReadService(): Pick<DocumentShareService, "readShared" | "readSharedImage" | "readSharedTarget"> {
  return new DocumentShareService(new MariaDbUnitOfWork(getDatabasePool()), new RandomShareTokenIssuer());
}

/**
 * `POST /api/task-results/ingest` (task knowledge export design §7). Like the
 * share entry it bypasses applicationServices(): the caller is an export
 * credential, not a browser identity, so no identity provider is built.
 */
export function taskIngestService(): Pick<IngestTaskResultService, "ingest"> {
  return new IngestTaskResultService(new MariaDbTaskKnowledgeUnitOfWork(getDatabasePool()));
}

/**
 * `GET /api/agent/*` (agent read access design §4). Like taskIngestService it
 * bypasses applicationServices(): the caller is an export credential, not a
 * browser identity, so no identity provider is built.
 */
export function agentReadServices(): {
  access: Pick<AgentReadAccessService, "authorize">;
  search: Pick<KnowledgeSearchService, "search">;
  context: Pick<AgentContextService, "build">;
  tasks: Pick<TaskResultReadService, "searchForAgent" | "get">;
} {
  const unitOfWork = new MariaDbUnitOfWork(getDatabasePool());
  const taskUnitOfWork = new MariaDbTaskKnowledgeUnitOfWork(getDatabasePool());
  return {
    access: new AgentReadAccessService(taskUnitOfWork),
    search: new KnowledgeSearchService(unitOfWork, new WorkspaceQueryService(unitOfWork)),
    context: new AgentContextService(unitOfWork),
    tasks: new TaskResultReadService(taskUnitOfWork),
  };
}

/**
 * `/api/agent/agent-documents` (agent documents design §4). Like agentReadServices it bypasses
 * applicationServices(): the caller is an export credential, not a browser identity.
 */
export function agentDocumentServices() {
  const unitOfWork = new MariaDbUnitOfWork(getDatabasePool());
  const taskUnitOfWork = new MariaDbTaskKnowledgeUnitOfWork(getDatabasePool());
  return {
    access: new AgentReadAccessService(taskUnitOfWork),
    agentDocuments: new AgentDocumentService(unitOfWork),
    reviews: new DocumentReviewService(unitOfWork, undefined, reviewWritesEnabled),
    sources: unitOfWork,
  };
}

/** Token-scoped public review projection, independent of identity-provider setup. */
export function reviewReadService(): Pick<DocumentReviewService, "queryForLink"> {
  return new DocumentReviewService(new MariaDbUnitOfWork(getDatabasePool()));
}

/** Verify the same provider/session dependencies used by request handling. */
export async function verifyProductionReadiness(options: {
  rolloutHubUserIds?: readonly string[];
} = {}): Promise<ProductionReadinessSummary> {
  return applicationServices().verifyProductionReadiness(options.rolloutHubUserIds);
}

export async function closeApplicationPool(): Promise<void> {
  await closeDatabasePool();
  services = undefined;
  companySessionReader = undefined;
}
