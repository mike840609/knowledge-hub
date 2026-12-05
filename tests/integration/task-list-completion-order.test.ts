import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbTaskKnowledgeUnitOfWork } from "@/infrastructure/database/mariadb/task-knowledge-transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { IngestTaskResultService } from "@/modules/task-knowledge/application/ingest-task-result";
import { ManageExportBindingService } from "@/modules/task-knowledge/application/manage-export-binding";
import { TaskLifecycleService } from "@/modules/task-knowledge/application/manage-task-lifecycle";
import { TASK_LIST_PAGE_SIZE, TaskResultReadService } from "@/modules/task-knowledge/application/read-task-results";
import type { TaskLifecycle } from "@/modules/task-knowledge/ports/task-export-store";
import { seedMySpace } from "./task-knowledge-fixtures";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });
afterEach(() => vi.unstubAllEnvs());

const uow = () => new MariaDbTaskKnowledgeUnitOfWork(pool);
const reads = () => new TaskResultReadService(uow());
const base = JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/task-artifact/artifact/valid.json"), "utf8"));

async function exporter() {
  const seed = await seedMySpace(pool);
  const caller = callerFromIdentity(seed.owner);
  const { token } = await new ManageExportBindingService(uow()).create(caller, { workspaceId: seed.workspaceId, label: "laptop" });
  const ingest = (body: Record<string, unknown>) =>
    new IngestTaskResultService(uow()).ingest(token, new TextEncoder().encode(JSON.stringify({ ...base, references: [], ...body })));
  /** One new task, created now, completed at `completedAt`. */
  const task = async (title: string, completedAt: string) => {
    const taskId = crypto.randomUUID();
    const { taskResultId } = await ingest({ taskId, artifactRevision: 1, title, completedAt });
    return { taskId, taskResultId };
  };
  return { ...seed, caller, ingest, task };
}

/** Every page of the list, following its cursors. */
async function allPages(caller: ReturnType<typeof callerFromIdentity>, workspaceId: string, lifecycle: TaskLifecycle = "ACTIVE") {
  const pages: string[][] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<TaskResultReadService["list"]>> = await reads().list(caller, workspaceId, { lifecycle, cursor });
    pages.push(page.items.map((item) => item.title));
    cursor = page.nextCursor;
  } while (cursor && pages.length < 10);
  return pages;
}

describe("Tasks list with task search off: completion order", () => {
  it("lists by when the agent finished, not when the result arrived, comparing offsets as instants", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const { caller, workspaceId, task } = await exporter();
    await task("arrived first, finished last", "2026-12-04T09:00:00Z");
    await task("arrived second, finished first", "2026-12-01T09:00:00Z");
    await task("arrived last, finished 05:00Z", "2026-12-04T08:00:00+03:00");
    await task("arrived later, finished 06:00Z", "2026-12-04T06:00:00Z");
    expect(await allPages(caller, workspaceId)).toEqual([[
      "arrived first, finished last", "arrived later, finished 06:00Z", "arrived last, finished 05:00Z", "arrived second, finished first",
    ]]);
  });

  it("sorts by the latest revision's completedAt, and keeps the lifecycles apart", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const { caller, workspaceId, task, ingest } = await exporter();
    const revised = await task("revised later", "2026-11-01T00:00:00Z");
    await task("middle", "2026-11-15T00:00:00Z");
    const archived = await task("archived", "2026-12-31T00:00:00Z");
    await ingest({ taskId: revised.taskId, artifactRevision: 2, title: "revised later", completedAt: "2026-11-30T00:00:00Z" });
    await new TaskLifecycleService(uow()).archive(caller, workspaceId, archived.taskResultId);
    expect(await allPages(caller, workspaceId)).toEqual([["revised later", "middle"]]);
    expect(await allPages(caller, workspaceId, "ARCHIVED")).toEqual([["archived"]]);
  });

  it("pages 50 at a time across a tie at the boundary without repeating or skipping, ties newest id first", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const { caller, workspaceId, task } = await exporter();
    // 48 distinct times, then six results finishing in the same millisecond: rows 49..54 tie across the page cut.
    const titles: string[] = [];
    for (let i = 0; i < TASK_LIST_PAGE_SIZE + 4; i++) {
      const completedAt = i < 48 ? new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString() : "2026-10-01T00:00:00.123Z";
      titles.push(`t${String(i).padStart(2, "0")}`);
      await task(titles[i], completedAt);
    }
    // Expected: distinct times newest first, then the tied six by id descending, which is newest-created first.
    const expected = [...titles.slice(0, 48).reverse(), ...titles.slice(48).reverse()];
    const pages = await allPages(caller, workspaceId);
    expect(pages.map((page) => page.length)).toEqual([TASK_LIST_PAGE_SIZE, 4]);
    expect(pages.flat()).toEqual(expected);
  });

  it("agrees with an unfiltered task search, page for page, and accepts its cursors", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const { caller, workspaceId, task } = await exporter();
    for (let i = 0; i < TASK_LIST_PAGE_SIZE + 2; i++) {
      // Creation order and completion order disagree, with repeated times.
      await task(`s${i}`, new Date(Date.UTC(2026, 10, 1) + ((i * 7) % 13) * 3_600_000).toISOString());
    }
    const off = await allPages(caller, workspaceId);
    const firstOff = await reads().list(caller, workspaceId, {});
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "true");
    const on = await allPages(caller, workspaceId);
    expect(on).toEqual(off);
    const secondOn = await reads().list(caller, workspaceId, { cursor: firstOff.nextCursor });
    expect(secondOn.resetCursor).toBe(false);
    expect(secondOn.items.map((item) => item.title)).toEqual(off[1]);
  });

  it("derives in MariaDB exactly the milliseconds the search projection takes from Date.parse", async () => {
    const { task } = await exporter();
    const edges = [
      "0001-01-01T00:00:00Z", "0000-01-01T00:00:00+23:59", "9999-12-31T23:59:59-23:00",
      "1969-12-31T23:59:59.9999Z", "2024-02-29T12:00:00.5-00:30", "2026-11-04T10:15:30.123456789+08:00", "1600-02-29T23:59:59.999+00:01",
    ];
    for (const completedAt of edges) {
      const { taskResultId } = await task(completedAt, completedAt);
      const [stored] = await pool.query<{ revision: unknown; projection: unknown }[]>(
        `SELECT r.completed_at_epoch_ms AS revision, p.completed_at_epoch_ms AS projection
          FROM task_result_revisions r JOIN task_result_search p ON p.task_result_id = r.task_result_id
          WHERE r.task_result_id = ?`,
        [taskResultId],
      );
      expect([Number(stored.revision), Number(stored.projection)], completedAt).toEqual([Date.parse(completedAt), Date.parse(completedAt)]);
    }
  });
});
