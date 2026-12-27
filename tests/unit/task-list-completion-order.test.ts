import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { TASK_LIST_PAGE_SIZE, TaskResultReadService } from "@/modules/task-knowledge/application/read-task-results";
import { decodeTaskSearchCursor, encodeTaskSearchCursor, taskSearchCriteriaDigest } from "@/modules/task-knowledge/domain/task-search-cursor";
import { parseTaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";
import type { TaskListRow } from "@/modules/task-knowledge/ports/task-export-store";
import type { TaskKnowledgeRepositories, TaskKnowledgeUnitOfWork } from "@/modules/task-knowledge/ports/unit-of-work";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { assertEveryRevisionHasCompletedAt } from "@/infrastructure/database/mariadb/migrations/038-task-revision-completed-at";

const workspaceId = "019a1e18-7a00-7000-8000-0a0000000002";
const ownerUserId = "019a1e18-7a00-7000-8000-0a0000000004";
const caller = { identity: { id: ownerUserId } } as CallerContext;
const artifact = JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/task-artifact/artifact/valid.json"), "utf8"));
const id = (n: number) => `019a1e18-7a00-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** Rows as the repository returns them: already most recently completed first. */
function row(n: number, completedAt: string): TaskListRow {
  return {
    task: {
      id: id(n), bindingId: id(9999), taskId: `t-${n}`, lifecycle: "ACTIVE", latestRevisionNo: 1,
      archivedBy: null, archivedAt: null, createdAt: new Date(), updatedAt: new Date(),
    },
    bindingLabel: "laptop", bindingStatus: "ACTIVE",
    artifactJson: JSON.stringify({ ...artifact, title: `Task ${n}`, completedAt }),
    completedAtEpochMs: Date.parse(completedAt),
  };
}

function service(rows: TaskListRow[]) {
  const listTasks = vi.fn(async () => rows);
  const searchTasks = vi.fn(async () => []);
  const repositories = {
    workspaces: { lockSharedById: async () => ({ workspaceId, kind: "PERSONAL", status: "ACTIVE", ownerUserId }) },
    taskExports: { listTasks, searchTasks, hasTasksInLifecycle: async () => true },
  } as unknown as TaskKnowledgeRepositories;
  const uow: TaskKnowledgeUnitOfWork = { run: async <T>(fn: (r: TaskKnowledgeRepositories) => Promise<T>) => fn(repositories) };
  return { reads: new TaskResultReadService(uow), listTasks, searchTasks };
}

const criteria = (archived = false) => taskSearchCriteriaDigest(parseTaskSearchQuery({ archived: archived ? "1" : undefined }), workspaceId);

afterEach(() => vi.unstubAllEnvs());

describe("Tasks list with task search off: completion order", () => {
  it("asks the store for the first page in completion order and keeps the order it returns", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    // Task 1 was created first but completed last; its id is the smallest.
    const f = service([row(1, "2026-12-04T09:00:00Z"), row(3, "2026-12-04T08:00:00+03:00"), row(2, "2026-12-04T04:00:00Z")]);
    const page = await f.reads.list(caller, workspaceId, { lifecycle: "ACTIVE", cursor: null });
    expect(f.listTasks).toHaveBeenCalledWith(workspaceId, { lifecycle: "ACTIVE", cursor: null, limit: TASK_LIST_PAGE_SIZE + 1 });
    expect(f.searchTasks).not.toHaveBeenCalled();
    expect(page.items.map((item) => item.taskResultId)).toEqual([id(1), id(3), id(2)]);
    expect(page.items[1].completedAt).toBe("2026-12-04T08:00:00+03:00");
    expect(page.nextCursor).toBeNull();
  });

  it("reads no more than a short list asks for", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const f = service([1, 2, 3, 4].map((n) => row(n, `2026-12-0${5 - n}T00:00:00Z`)));
    const page = await f.reads.list(caller, workspaceId, { lifecycle: "ACTIVE", limit: 3 });
    expect(f.listTasks).toHaveBeenCalledWith(workspaceId, { lifecycle: "ACTIVE", cursor: null, limit: 4 });
    expect(page.items.map((item) => item.taskResultId)).toEqual([id(1), id(2), id(3)]);
    expect(page.nextCursor).not.toBeNull();
    await f.reads.list(caller, workspaceId, { limit: 500 });
    expect(f.listTasks).toHaveBeenLastCalledWith(workspaceId, { lifecycle: "ACTIVE", cursor: null, limit: TASK_LIST_PAGE_SIZE + 1 });
  });

  it("cuts a full page at 50 and points the next page at the last row shown, by completion time and id", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    // Rows 50 and 51 (1-based) complete in the same millisecond: the boundary falls inside a tie.
    const rows = Array.from({ length: TASK_LIST_PAGE_SIZE + 1 }, (_, i) =>
      row(1000 - i, i >= TASK_LIST_PAGE_SIZE - 1 ? "2026-12-01T00:00:00.000Z" : new Date(Date.UTC(2026, 11, 4) - i * 60_000).toISOString()));
    const f = service(rows);
    const page = await f.reads.list(caller, workspaceId, {});
    expect(page.items).toHaveLength(TASK_LIST_PAGE_SIZE);
    expect(page.items.at(-1)?.taskResultId).toBe(id(1000 - (TASK_LIST_PAGE_SIZE - 1)));
    expect(decodeTaskSearchCursor(page.nextCursor, criteria())).toEqual({
      cursor: { completedAtEpochMs: Date.parse("2026-12-01T00:00:00.000Z"), taskResultId: id(1000 - (TASK_LIST_PAGE_SIZE - 1)) },
      reset: false,
    });

    await f.reads.list(caller, workspaceId, { cursor: page.nextCursor });
    expect(f.listTasks).toHaveBeenLastCalledWith(workspaceId, {
      lifecycle: "ACTIVE", limit: TASK_LIST_PAGE_SIZE + 1,
      cursor: { completedAtEpochMs: Date.parse("2026-12-01T00:00:00.000Z"), taskResultId: id(1000 - (TASK_LIST_PAGE_SIZE - 1)) },
    });
  });

  it("issues no next page when exactly 50 tasks remain", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const f = service(Array.from({ length: TASK_LIST_PAGE_SIZE }, (_, i) => row(500 - i, "2026-12-01T00:00:00Z")));
    const page = await f.reads.list(caller, workspaceId, {});
    expect(page.items).toHaveLength(TASK_LIST_PAGE_SIZE);
    expect(page.nextCursor).toBeNull();
  });

  it("starts from the first page for a legacy id cursor, a malformed one, or one from the other lifecycle or Workspace", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const f = service([]);
    const at = { completedAtEpochMs: Date.parse("2026-12-01T00:00:00Z"), taskResultId: id(7) };
    const otherWorkspace = taskSearchCriteriaDigest(parseTaskSearchQuery({}), id(8));
    for (const cursor of [id(7), "broken!", "", encodeTaskSearchCursor(at, criteria(true)), encodeTaskSearchCursor(at, otherWorkspace)]) {
      await f.reads.list(caller, workspaceId, { lifecycle: "ACTIVE", cursor });
      expect(f.listTasks).toHaveBeenLastCalledWith(workspaceId, { lifecycle: "ACTIVE", cursor: null, limit: TASK_LIST_PAGE_SIZE + 1 });
    }
    await f.reads.list(caller, workspaceId, { lifecycle: "ARCHIVED", cursor: encodeTaskSearchCursor(at, criteria(true)) });
    expect(f.listTasks).toHaveBeenLastCalledWith(workspaceId, { lifecycle: "ARCHIVED", cursor: at, limit: TASK_LIST_PAGE_SIZE + 1 });
  });

  it("hands out the cursor an unfiltered task search reads, so the order survives turning search on", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const rows = Array.from({ length: TASK_LIST_PAGE_SIZE + 1 }, (_, i) => row(200 - i, new Date(Date.UTC(2026, 11, 4) - i * 1000).toISOString()));
    const off = await service(rows).reads.list(caller, workspaceId, {});

    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "true");
    const on = service([]);
    const page = await on.reads.list(caller, workspaceId, { cursor: off.nextCursor, search: parseTaskSearchQuery({}) });
    expect(page.resetCursor).toBe(false);
    expect(on.searchTasks).toHaveBeenCalledWith(workspaceId, ownerUserId, parseTaskSearchQuery({}),
      { completedAtEpochMs: rows[TASK_LIST_PAGE_SIZE - 1].completedAtEpochMs, taskResultId: id(200 - (TASK_LIST_PAGE_SIZE - 1)) }, TASK_LIST_PAGE_SIZE + 1);
  });
});

describe("migration 038: completion time on task revisions", () => {
  const migration = migrations.find((item) => item.name === "task-revision-completed-at");

  it("is registered once, after the last migration, as a database-derived column the application never writes", () => {
    expect(migration).toMatchObject({ version: 38 });
    // Migration 039 (page lock) follows it; 038 keeps its place in the ledger.
    expect(migrations.map((item) => item.version).indexOf(38)).toBe(37);
    const sql = migration?.statements.join("\n") ?? "";
    expect(sql).toMatch(/ALTER TABLE task_result_revisions\s+ADD COLUMN completed_at_epoch_ms BIGINT SIGNED AS \(/);
    expect(sql).toContain("JSON_VALUE(artifact_json, '$.completedAt')");
    expect(sql).toContain(") PERSISTENT");
    expect(sql).toContain("CHECK (completed_at_epoch_ms IS NOT NULL)");
    expect(sql).not.toMatch(/\b(UPDATE|INSERT|DELETE|DROP)\b/);
  });

  it("refuses before any ledger row when a stored revision has no completedAt, rather than placing it anywhere", async () => {
    const connection = (missing: number) => ({ query: vi.fn(async () => [{ missing: BigInt(missing) }]) });
    await expect(assertEveryRevisionHasCompletedAt(connection(0) as never)).resolves.toBeUndefined();
    await expect(assertEveryRevisionHasCompletedAt(connection(2) as never)).rejects.toThrow(/2 task revision\(s\) have no Artifact V1 completedAt/);
    expect(migration?.beforeApply).toBe(assertEveryRevisionHasCompletedAt);
  });
});
