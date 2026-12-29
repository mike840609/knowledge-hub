import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { DomainError } from "@/shared/domain/errors";
import { isUuid } from "@/shared/ids/uuid";
import { decodeTaskSearchCursor, encodeTaskSearchCursor, taskSearchCriteriaDigest } from "../domain/task-search-cursor";
import { parseTaskSearchQuery, type TaskSearchQuery } from "../domain/task-search-query";
import { TaskSearchUnavailableError } from "../domain/task-errors";
import { buildTaskSearchPreview } from "../domain/task-search-preview";
import { parseTaskContent, type TaskContentV1 } from "../domain/task-artifact";
import type { TaskReferenceInput } from "../domain/task-references";
import type { ExportBindingStatus, ReferenceResolution, TaskLifecycle, TaskScope } from "../ports/task-export-store";
import type { TaskKnowledgeRepositories, TaskKnowledgeUnitOfWork } from "../ports/unit-of-work";
import { readTaskReferenceAvailability } from "./internal/resolve-task-references";
import { assertOwnedPersonal } from "./manage-export-binding";

export const TASK_LIST_PAGE_SIZE = 50;

export const taskResultNotFound = () => new DomainError("TASK_RESULT_NOT_FOUND", "Task result not found.");

export type TaskContent = TaskContentV1;

export type TaskListItem = {
  taskResultId: string;
  title: string;
  agent: string;
  completedAt: string;
  verificationStatus: string;
  lifecycle: TaskLifecycle;
  latestRevisionNo: number;
  bindingLabel: string;
  bindingStatus: ExportBindingStatus;
  summary?: string;
};

/** A WIKI reference's state now; `document` is set only while the viewer may open it. External references carry no state. */
export type TaskReferenceView = {
  reference: TaskReferenceInput;
  state: ReferenceResolution | null;
  document: { documentId: string; sourceId: string; title: string | null } | null;
};

export type TaskResultDetail = {
  taskResultId: string;
  lifecycle: TaskLifecycle;
  archivedAt: Date | null;
  latestRevisionNo: number;
  revisionNo: number;
  revisionHistory: { revisionNo: number; createdAt: Date }[];
  binding: { label: string; status: ExportBindingStatus };
  content: TaskContent;
  references: TaskReferenceView[];
};

/** The stored artifact minus the CLI-owned identity fields, held to the content contract again. */
function content(artifactJson: string): TaskContent {
  const raw = JSON.parse(artifactJson) as Record<string, unknown>;
  for (const key of ["schemaVersion", "taskId", "artifactRevision"]) delete raw[key];
  return parseTaskContent(raw);
}

/**
 * Owner-only reads of Task Results in their own ACTIVE My Space. Reads take a
 * caller; the export credential reads only through `AgentReadAccessService.authorize`.
 */
export class TaskResultReadService {
  constructor(private readonly unitOfWork: TaskKnowledgeUnitOfWork) {}

  /** Validate owner scope without executing any Tasks search or list SQL. */
  async assertOwnedMySpace(caller: CallerContext, workspaceId: string): Promise<void> {
    if (!isUuid(workspaceId)) throw new DomainError("WORKSPACE_NOT_FOUND", "Workspace not found.");
    await this.unitOfWork.run(async (r) => {
      assertOwnedPersonal(caller, await r.workspaces.lockSharedById(workspaceId));
    });
  }

  /** First page only. Rank the owner's active results before taking the agent's bounded slice. */
  async searchForAgent(caller: CallerContext, workspaceId: string, q: string, limit: number) {
    if (!isUuid(workspaceId)) throw new DomainError("WORKSPACE_NOT_FOUND", "Workspace not found.");
    if (process.env.TASK_SEARCH_READ_ENABLED !== "true") throw new TaskSearchUnavailableError("Task search is not enabled on this Hub.");
    const search = parseTaskSearchQuery({ q });
    return this.unitOfWork.run(async (r) => {
      assertOwnedPersonal(caller, await r.workspaces.lockSharedById(workspaceId));
      const records = await r.taskExports.searchTasks(workspaceId, caller.identity.id, search, null, limit, "relevance");
      return records.map(row => ({
        taskResultId: row.taskResultId, title: row.title, summary: buildTaskSearchPreview(row.summary, row.searchBody, search.terms),
      }));
    });
  }

  async list(
    caller: CallerContext, workspaceId: string,
    query: { lifecycle?: TaskLifecycle; cursor?: string | null; search?: TaskSearchQuery; /** Fewer than a page: a short list of the latest. */ limit?: number },
  ): Promise<{ items: TaskListItem[]; nextCursor: string | null; hasTasksInLifecycle?: boolean; resetCursor?: boolean }> {
    if (!isUuid(workspaceId)) throw new DomainError("WORKSPACE_NOT_FOUND", "Workspace not found.");
    const pageSize = Math.min(query.limit ?? TASK_LIST_PAGE_SIZE, TASK_LIST_PAGE_SIZE);
    return this.unitOfWork.run(async (r) => {
      assertOwnedPersonal(caller, await r.workspaces.lockSharedById(workspaceId));
      if (process.env.TASK_SEARCH_READ_ENABLED === "true") {
        const search = query.search ?? parseTaskSearchQuery({archived: query.lifecycle === "ARCHIVED" ? "1" : undefined});
        const criteria = taskSearchCriteriaDigest(search, workspaceId);
        const decoded = decodeTaskSearchCursor(query.cursor, criteria);
        const records = await r.taskExports.searchTasks(
          workspaceId, caller.identity.id, search, decoded.cursor, pageSize + 1,
        );
        const visible = records.slice(0, pageSize);
        const items: TaskListItem[] = visible.map((row) => ({
          taskResultId: row.taskResultId, title: row.title, summary: buildTaskSearchPreview(row.summary, row.searchBody, search.terms),
          agent: row.agent, completedAt: new Date(row.completedAtEpochMs).toISOString(),
          verificationStatus: row.verificationStatus, lifecycle: row.lifecycle,
          latestRevisionNo: row.latestRevisionNo, bindingLabel: row.bindingLabel,
          bindingStatus: row.bindingStatus,
        }));
        const last = visible.at(-1);
        const nextCursor = records.length > pageSize && last
          ? encodeTaskSearchCursor({completedAtEpochMs: last.completedAtEpochMs, taskResultId: last.taskResultId}, criteria)
          : null;
        const hasTasksInLifecycle = items.length > 0 || await r.taskExports.hasTasksInLifecycle(
          workspaceId, caller.identity.id, search.lifecycle,
        );
        return {items, nextCursor, hasTasksInLifecycle, resetCursor: decoded.reset};
      }
      // Search off: an unfiltered search's order and cursor, read from the revisions rather than the projection,
      // which may not be backfilled yet (2026-12-05 tasks page completion order design).
      const lifecycle = query.lifecycle ?? "ACTIVE";
      const criteria = taskSearchCriteriaDigest(parseTaskSearchQuery({ archived: lifecycle === "ARCHIVED" ? "1" : undefined }), workspaceId);
      const decoded = decodeTaskSearchCursor(query.cursor, criteria);
      const rows = await r.taskExports.listTasks(workspaceId, { lifecycle, cursor: decoded.cursor, limit: pageSize + 1 });
      const visible = rows.slice(0, pageSize);
      const items = visible.map(({ task, bindingLabel, bindingStatus, artifactJson }) => {
        const { title, agent, completedAt, verification } = content(artifactJson);
        return {
          taskResultId: task.id, title, agent, completedAt, verificationStatus: verification.status,
          lifecycle: task.lifecycle, latestRevisionNo: task.latestRevisionNo, bindingLabel, bindingStatus,
        };
      });
      const last = visible.at(-1);
      const nextCursor = rows.length > pageSize && last
        ? encodeTaskSearchCursor({ completedAtEpochMs: last.completedAtEpochMs, taskResultId: last.task.id }, criteria)
        : null;
      return { items, nextCursor };
    });
  }

  async get(caller: CallerContext, workspaceId: string, taskResultId: string, options: { revisionNo?: number } = {}): Promise<TaskResultDetail> {
    if (!isUuid(workspaceId)) throw new DomainError("WORKSPACE_NOT_FOUND", "Workspace not found.");
    return this.unitOfWork.run(async (r) => {
      const scope = await ownedTaskScope(r, caller, workspaceId, taskResultId);
      const { task, binding } = scope;
      const revisionNo = options.revisionNo ?? task.latestRevisionNo;
      const revision = await r.taskExports.getRevision(task.id, revisionNo);
      if (!revision) throw taskResultNotFound();
      const stored = await r.taskExports.listReferences(task.id, revisionNo);
      const references: TaskReferenceView[] = [];
      for (const item of stored) {
        if (item.resolution === null) { references.push({ reference: item.reference, state: null, document: null }); continue; }
        const available = await readTaskReferenceAvailability(r, caller, { workspaceId, reference: item });
        const document = available === "RESOLVED" && item.resolvedDocumentId ? await r.documents.getState(item.resolvedDocumentId) : null;
        references.push({
          reference: item.reference,
          state: item.resolution === "RESOLVED" ? available : item.resolution,
          document: document ? { documentId: document.documentId, sourceId: document.sourceId, title: document.title } : null,
        });
      }
      return {
        taskResultId: task.id, lifecycle: task.lifecycle, archivedAt: task.archivedAt, latestRevisionNo: task.latestRevisionNo, revisionNo,
        revisionHistory: await r.taskExports.listRevisions(task.id),
        binding: { label: binding.label, status: binding.status },
        content: content(revision.artifactJson),
        references,
      };
    });
  }
}

/** The caller's own ACTIVE My Space, and a task whose binding's Source lies in it; anything else is not found. */
export async function ownedTaskScope(r: TaskKnowledgeRepositories, caller: CallerContext, workspaceId: string, taskResultId: string): Promise<TaskScope> {
  assertOwnedPersonal(caller, await r.workspaces.lockSharedById(workspaceId));
  const scope = isUuid(taskResultId) ? await r.taskExports.getTaskScope(taskResultId) : null;
  if (!scope || scope.binding.workspaceId !== workspaceId || scope.binding.ownerUserId !== caller.identity.id) throw taskResultNotFound();
  return scope;
}
