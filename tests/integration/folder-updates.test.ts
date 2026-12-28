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
