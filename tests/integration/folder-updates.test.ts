import { beforeAll, afterAll, expect, it } from "vitest";
import type { Pool } from "mariadb";
import {
  provisionIsolatedDatabase,
  disposeIsolatedDatabase,
} from "../../scripts/db/test-database";
import {
  runMigrations,
  type IsolatedDatabaseHandle,
} from "../../scripts/db/migrate";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { createSourceFixture, fixtureCaller } from "../fixtures/knowledge";
import { prepareReadingImport } from "../fixtures/folder-reading";
import { logStatements } from "../fixtures/statement-log";
import { buildApplicationServices } from "@/server/composition";
let pool: Pool,
  handle: IsolatedDatabaseHandle,
  uow: MariaDbUnitOfWork,
  s: ReturnType<typeof buildApplicationServices>,
  workspaceId: string;
beforeAll(async () => {
  handle = await provisionIsolatedDatabase("test");
  pool = createDatabasePool({
    ...databaseConfig("test"),
    database: handle.databaseName,
  });
  await runMigrations(pool);
  uow = new MariaDbUnitOfWork(pool);
  workspaceId = (await createSourceFixture(pool)).workspaceId;
  await pool.query(
    "UPDATE workspaces SET name='My Space',workspace_type='PERSONAL',personal_owner_user_id=? WHERE id=?",
    [fixtureCaller().identity.id, workspaceId],
  );
  s = buildApplicationServices(pool);
});
afterAll(async () => {
  await pool?.end();
  if (handle) await disposeIsolatedDatabase(handle);
});
it("tracks immutable revision reads and excludes move-only updates", async () => {
  const file = (text: string, path = "a.md") => [
    { path, text: `---\nknowledge_id: stable\n---\n# Article\n${text}` },
  ];
  const a = await s.imports.apply.apply(
    fixtureCaller(),
    await prepareReadingImport(uow, workspaceId, null, file("one")),
  );
  if (a.kind !== "APPLIED") throw Error("fixture");
  await s.imports.apply.apply(
    fixtureCaller(),
    await prepareReadingImport(uow, workspaceId, a.sourceId, file("two")),
  );
  const page = await s.folderUpdates.list(fixtureCaller(), workspaceId, {
    limit: 20,
  });
  const latest = page.runs[0].changes[0];
  expect(latest.unread).toBe(true);
  expect(latest.afterRevisionNo).toBe(2);
  const rev1 = await s.queries.getRevision(
    fixtureCaller(),
    latest.documentId!,
    1,
  );
  await s.documentReadProgress.markRead(fixtureCaller(), {
    workspaceId,
    documentId: latest.documentId!,
    revisionId: rev1.id,
  });
  expect(
    (
      await s.folderUpdates.list(fixtureCaller(), workspaceId, {
        limit: 20,
        unreadOnly: true,
      })
    ).runs[0].changes[0].afterRevisionNo,
  ).toBe(2);
  await s.documentReadProgress.markRead(fixtureCaller(), {
    workspaceId,
    documentId: latest.documentId!,
    revisionId: latest.afterRevisionId!,
  });
  expect(
    (
      await s.folderUpdates.list(fixtureCaller(), workspaceId, {
        limit: 20,
        unreadOnly: true,
      })
    ).runs,
  ).toHaveLength(0);
  await s.imports.apply.apply(
    fixtureCaller(),
    await prepareReadingImport(
      uow,
      workspaceId,
      a.sourceId,
      file("two", "moved/a.md"),
    ),
  );
  expect(
    (await s.folderUpdates.list(fixtureCaller(), workspaceId, { limit: 20 }))
      .runs,
  ).toHaveLength(2);
});

it("does not count a folder's first import as unread, and clears the rest at once", async () => {
  const file = (name: string, text: string) => ({ path: `${name}.md`, text: `---\nknowledge_id: mark-${name}\n---\n# ${name}\n${text}` });
  const first = await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, null, [file("one", "1"), file("two", "1")]));
  if (first.kind !== "APPLIED") throw Error("fixture");
  const sourceId = first.sourceId;
  const list = (unreadOnly = false) => s.folderUpdates.list(fixtureCaller(), workspaceId, { sourceId, limit: 20, unreadOnly });
  const unread = async () => (await s.personalProfile.documents(fixtureCaller(), workspaceId, { filter: "unread", days: 7 })).items.filter((item) => item.sourceId === sourceId).length;
  let page = await list();
  expect(page.runs[0]).toMatchObject({ firstImport: true, added: 2 });
  expect(page.runs[0].changes.map((c) => c.unread)).toEqual([false, false]);
  expect((await list(true)).runs).toHaveLength(0);
  expect(await unread()).toBe(0);

  await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, sourceId, [file("one", "2"), file("two", "1")]));
  page = await list();
  expect(page.runs.map((run) => [run.firstImport, run.changes.filter((c) => c.unread).length])).toEqual([[false, 1], [true, 0]]);
  expect(await unread()).toBe(1);

  const activity = async () => Number((await pool.query("SELECT (SELECT COUNT(*) FROM document_read_activity) + (SELECT COUNT(*) FROM document_read_progress) AS n"))[0].n);
  const read = await activity();
  const seen = page.runs[0].run.completedAt!;
  await new Promise((resolve) => setTimeout(resolve, 5));
  await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, sourceId, [file("one", "2"), file("two", "2")]));
  await s.updatesRead.markAllRead(fixtureCaller(), workspaceId, seen.toISOString());
  // What arrived after the page was drawn stays unread; it was not reading, so no reading is recorded.
  expect((await list(true)).runs.flatMap((run) => run.changes.map((c) => c.title))).toEqual(["two"]);
  expect(await unread()).toBe(1);
  expect(await activity()).toBe(read);

  await s.updatesRead.markAllRead(fixtureCaller(), workspaceId, new Date().toISOString());
  expect((await list(true)).runs).toHaveLength(0);
  expect(await unread()).toBe(0);
  // Everything older is cleared too, so there is no older page to offer.
  const clearedPage = (unreadOnly: boolean) => s.folderUpdates.list(fixtureCaller(), workspaceId, { sourceId, limit: 1, unreadOnly });
  expect((await clearedPage(true)).nextCursor).toBeNull();
  expect((await clearedPage(false)).nextCursor).not.toBeNull();
  // An older page never brings back what a newer one cleared.
  await s.updatesRead.markAllRead(fixtureCaller(), workspaceId, seen.toISOString());
  expect((await list(true)).runs).toHaveLength(0);
  await expect(s.updatesRead.markAllRead(fixtureCaller(), workspaceId, "yesterday")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  // Nor can one from the future clear what has not come yet.
  await s.updatesRead.markAllRead(fixtureCaller(), workspaceId, "2999-01-01T00:00:00.000Z");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, sourceId, [file("one", "3"), file("two", "2")]));
  expect((await list(true)).runs).toHaveLength(1);
  await expect(s.updatesRead.markAllRead(fixtureCaller(), "0199f000-0000-7000-8000-000000009999", seen.toISOString())).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
});

it("bounds full-feed and Home documents and omits archived unread articles", async () => {
  const files = Array.from({ length: 52 }, (_, i) => ({
    path: `d${i}.md`,
    text: `# Bounded ${i}\nContent`,
  }));
  const a = await s.imports.apply.apply(
    fixtureCaller(),
    await prepareReadingImport(uow, workspaceId, null, files),
  );
  if (a.kind !== "APPLIED") throw Error("fixture");
  const full = await s.folderUpdates.list(fixtureCaller(), workspaceId, {
    sourceId: a.sourceId,
    limit: 20,
  });
  expect(full.runs[0].changes).toHaveLength(50);
  expect(full.runs[0].totalChanges).toBe(52);
  const home = await s.folderUpdates.list(fixtureCaller(), workspaceId, {
    sourceId: a.sourceId,
    limit: 3,
    documentsPerRun: 5,
  });
  expect(home.runs[0].changes).toHaveLength(5);
  const archived = home.runs[0].changes[0].documentId!;
  await uow.run((r) =>
    r.documents.updateStatus(archived, "ARCHIVED", fixtureCaller().identity.id),
  );
  expect(
    (
      await s.folderUpdates.list(fixtureCaller(), workspaceId, {
        sourceId: a.sourceId,
        limit: 20,
      })
    ).runs[0].totalChanges,
  ).toBe(51);
  expect(
    (
      await s.folderUpdates.list(fixtureCaller(), workspaceId, {
        sourceId: a.sourceId,
        limit: 20,
      })
    ).runs[0].changes.some((c) => c.documentId === archived),
  ).toBe(false);
});

it("reads several runs' changes together, each run with its own limit and counts", async () => {
  const file = (name: string, text: string, folder = "") => ({ path: `${folder}${name}.md`, text: `---\nknowledge_id: together-${name}\n---\n# ${name}\n${text}` });
  const apply = async (sourceId: string | null, files: Array<{ path: string; text: string }>) => {
    const applied = await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, sourceId, files));
    if (applied.kind !== "APPLIED") throw Error("fixture");
    return applied.sourceId;
  };
  const sourceId = await apply(null, [file("one", "1"), file("two", "1"), file("three", "1")]);
  await apply(sourceId, [file("one", "2"), file("two", "1"), file("three", "1"), file("four", "1")]);
  // Moved only: nothing new to read in it.
  await apply(sourceId, [file("one", "2", "moved/"), file("two", "1"), file("three", "1"), file("four", "1")]);
  const { log, runs, together } = await uow.read(async (r) => {
    const runs = (await r.syncRunChanges.listAppliedRuns(workspaceId, { sourceId, limit: 20 })).map((run) => run.id);
    const log = logStatements(pool);
    const together = (limit: number, unreadOnly = false) => new MariaDbUnitOfWork(log.pool).read((logged) => logged.syncRunChanges.listReadingChanges(runs, { userId: fixtureCaller().identity.id, workspaceId, unreadOnly, limit }));
    return { log, runs, together };
  });
  const [moved, second, first] = runs;
  const shape = (found: Awaited<ReturnType<typeof together>>) => runs.map((id) => { const run = found.get(id); return run && { titles: run.changes.map((c) => c.title), total: run.total, added: run.added, updated: run.updated }; });
  expect(shape(await together(50))).toEqual([
    undefined,
    { titles: ["four", "one"], total: 2, added: 1, updated: 1 },
    { titles: ["one", "three", "two"], total: 3, added: 3, updated: 0 },
  ]);
  expect(log.statements).toHaveLength(2);
  // The limit is each run's, and the counts are of all of its changes.
  expect(shape(await together(1))).toEqual([
    undefined,
    { titles: ["four"], total: 2, added: 1, updated: 1 },
    { titles: ["one"], total: 3, added: 3, updated: 0 },
  ]);
  const two = (await together(50)).get(first)!.changes.find((change) => change.title === "two")!;
  await s.documentReadProgress.markRead(fixtureCaller(), { workspaceId, documentId: two.documentId!, revisionId: two.afterRevisionId! });
  expect((await together(50, true)).get(first)).toMatchObject({ total: 2, added: 2, updated: 0 });
  expect((await together(50, true)).get(second)).toMatchObject({ total: 2, added: 1, updated: 1 });
  expect((await together(50)).has(moved)).toBe(false);
  expect(await uow.read((r) => r.syncRunChanges.listReadingChanges([], { userId: fixtureCaller().identity.id, workspaceId, limit: 5 }))).toEqual(new Map());
});

it("reads a folder's history, health and pending preview without a transaction", async () => {
  const file = (text: string) => [{ path: "a.md", text: `---\nknowledge_id: read-only\n---\n# Read only\n${text}` }];
  const first = await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, null, file("one")));
  if (first.kind !== "APPLIED") throw Error("fixture");
  const { sourceId } = first;
  await s.imports.apply.apply(fixtureCaller(), await prepareReadingImport(uow, workspaceId, sourceId, file("two")));
  const pending = await prepareReadingImport(uow, workspaceId, sourceId, file("three"));
  const [latest] = (await s.folderUpdates.list(fixtureCaller(), workspaceId, { sourceId, limit: 1 })).runs;
  const log = logStatements(pool), logged = buildApplicationServices(log.pool);
  const reads: Record<string, () => Promise<unknown>> = {
    updates: async () => expect((await logged.folderUpdates.list(fixtureCaller(), workspaceId, { sourceId, limit: 20 })).runs).toHaveLength(2),
    run: async () => expect((await logged.syncReading.get(fixtureCaller(), workspaceId, sourceId, latest.run.id)).changes).toHaveLength(1),
    health: async () => expect((await logged.sourceHealth.get(fixtureCaller(), workspaceId, sourceId)).diagnostics).toEqual([]),
    scope: async () => expect((await logged.importScope.get(fixtureCaller(), sourceId)).syncVersion).toBe(2),
    preview: async () => expect((await logged.imports.preview.get(fixtureCaller(), pending)).state).toBe("READY"),
    diff: async () => expect((await logged.imports.diff.get(fixtureCaller(), pending, "a.md")).beforeRevisionId).not.toBeNull(),
  };
  const opened: string[] = [];
  for (const [name, read] of Object.entries(reads)) {
    log.statements.length = 0;
    await read();
    if (log.statements.includes("BEGIN")) opened.push(name);
  }
  expect(opened).toEqual([]);
});
