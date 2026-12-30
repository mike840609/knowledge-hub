import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { bindSourceProjection } from "@/modules/sources/application/source-knowledge-projection-service";
import type { SourceRepositories } from "@/modules/sources/ports/unit-of-work";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { createSourceFixture, fixtureCaller, fixtureIdentity, resetFixtureOwner } from "../fixtures/knowledge";
import { logStatements } from "../fixtures/statement-log";

/** List read batching design, "Folder sync": what a sync writes, each time many rows in one statement. */
let pool: Pool;
beforeAll(() => { resetFixtureOwner(); pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

/** A Source with a folder and three notes at its top, `a`, `b` and `c`. */
async function threeNotes() {
  const { source, folderId, workspaceId } = await createSourceFixture(pool, { managed: true });
  const entryIds = [uuidv7(), uuidv7(), uuidv7()];
  const created = await new MariaDbUnitOfWork(pool).run((repositories) =>
    bindSourceProjection(repositories, { id: source.id, workspaceId }).projectDocuments(fixtureCaller(), ["a", "b", "c"].map((title, n) => ({
      sourceId: source.id, parentId: null, title, markdown: `# ${title}\n\nSee [[a]] and [[b]].`, metadata: {},
      mapping: { sourceEntryId: entryIds[n], externalId: null, sourcePath: `${title}.md` },
    }))));
  const [a, b, c] = created.map((note, n) => ({ ...note, entryId: entryIds[n] }));
  return { sourceId: source.id, folderId, a, b, c };
}

/** Does the work in one transaction and says how many statements it took, those of the transaction itself left out. */
async function counted(work: (repositories: SourceRepositories) => Promise<unknown>) {
  const log = logStatements(pool);
  await new MariaDbUnitOfWork(log.pool).run(work);
  return log.statements.filter((statement) => !/^(BEGIN|COMMIT)$/.test(statement)).length;
}
const one = async <T>(sql: string, ...values: unknown[]) => (await pool.query<T[]>(sql, values))[0];
type Row = Record<string, unknown>;
const actor = () => fixtureIdentity.id;

let notes: Awaited<ReturnType<typeof threeNotes>>;
beforeEach(async () => { notes = await threeNotes(); });

describe("many rows in one statement", () => {
  it("puts nodes under their parents at their places", async () => {
    const node = (id: string) => one<Row>("SELECT parent_id, position FROM knowledge_tree_nodes WHERE id = ?", id);
    const untouched = await node(notes.b.treeNodeId);
    expect(await counted((r) => r.tree.updatePlacements([
      { nodeId: notes.a.treeNodeId, parentId: notes.folderId, position: 7 }, { nodeId: notes.c.treeNodeId, parentId: null, position: 9 },
    ], actor()))).toBe(1);
    expect(await node(notes.a.treeNodeId)).toEqual({ parent_id: notes.folderId, position: 7 });
    expect(await node(notes.c.treeNodeId)).toEqual({ parent_id: null, position: 9 });
    expect(await node(notes.b.treeNodeId)).toEqual(untouched);
  });

  it("archives and restores notes with who and when, on the note, its node and its entry", async () => {
    const lifecycle = async (documentId: string) => {
      const tables = { knowledge_documents: "id", knowledge_tree_nodes: "document_id", source_entries: "document_id" };
      return Promise.all(Object.entries(tables).map(([table, key]) => one<Row>(`SELECT status, archived_by, archived_at IS NOT NULL dated FROM ${table} WHERE ${key} = ?`, documentId)));
    };
    const seen = async (documentId: string) => (await one<{ at: string }>("SELECT CAST(last_seen_at AS CHAR) at FROM source_entries WHERE document_id = ?", documentId)).at;
    const both = [notes.a, notes.b], ids = both.map((note) => note.documentId), nodeIds = both.map((note) => note.treeNodeId);
    const gone = new Date("2026-12-30T10:00:00.123Z");
    expect(await counted(async (r) => {
      await r.documents.updateStatuses(ids, "ARCHIVED", actor());
      await r.tree.updateStatuses(nodeIds, "ARCHIVED", actor());
      await r.entries.updateStatuses(notes.sourceId, nodeIds, "ARCHIVED", actor(), gone);
    })).toBe(3);
    const archived = { status: "ARCHIVED", archived_by: actor(), dated: 1 }, active = { status: "ACTIVE", archived_by: null, dated: 0 };
    expect(await lifecycle(notes.a.documentId)).toEqual([archived, archived, archived]);
    expect(await lifecycle(notes.b.documentId)).toEqual([archived, archived, archived]);
    expect(await lifecycle(notes.c.documentId)).toEqual([active, active, active]);
    // An entry was last seen when its note went away, and stays so when the note comes back.
    expect(await seen(notes.a.documentId)).toBe("2026-12-30 10:00:00.123000");
    // One that already is what it should be keeps its own time.
    await new MariaDbUnitOfWork(pool).run((r) => r.entries.updateStatuses(notes.sourceId, nodeIds, "ARCHIVED", actor(), new Date("2027-01-01T00:00:00Z")));
    expect(await seen(notes.a.documentId)).toBe("2026-12-30 10:00:00.123000");
    await new MariaDbUnitOfWork(pool).run(async (r) => {
      await r.documents.updateStatuses(ids, "ACTIVE", actor());
      await r.tree.updateStatuses(nodeIds, "ACTIVE", actor());
      await r.entries.updateStatuses(notes.sourceId, nodeIds, "ACTIVE", actor(), new Date("2027-01-01T00:00:00Z"));
    });
    expect(await lifecycle(notes.a.documentId)).toEqual([active, active, active]);
    expect(await seen(notes.a.documentId)).toBe("2026-12-30 10:00:00.123000");
  });

  it("gives each note its own path, hash and external id", async () => {
    const entry = (id: string) => one<Row>("SELECT external_id, source_path, content_hash, CAST(last_seen_at AS CHAR) seen FROM source_entries WHERE id = ?", id);
    const untouched = await entry(notes.c.entryId);
    const at = new Date("2026-12-30T11:00:00Z"), seen = "2026-12-30 11:00:00.000000";
    expect(await counted(async (r) => {
      await r.entries.updateLocators([
        { entryId: notes.a.entryId, sourcePath: "it's/a.md", contentHash: "a".repeat(64) }, { entryId: notes.b.entryId, sourcePath: "資料/b.md", contentHash: "b".repeat(64) },
      ], actor(), at);
      await r.entries.setExternalIds([{ entryId: notes.a.entryId, externalId: "K-1" }, { entryId: notes.b.entryId, externalId: "K-2" }], actor(), at);
    })).toBe(2);
    expect(await entry(notes.a.entryId)).toEqual({ external_id: "K-1", source_path: "it's/a.md", content_hash: "a".repeat(64), seen });
    expect(await entry(notes.b.entryId)).toEqual({ external_id: "K-2", source_path: "資料/b.md", content_hash: "b".repeat(64), seen });
    expect(await entry(notes.c.entryId)).toEqual(untouched);
    const found = await new MariaDbUnitOfWork(pool).read(async (r) => ({
      byId: await r.entries.findByIds([notes.a.entryId, uuidv7(), notes.c.entryId]),
      byExternalId: await r.entries.findByExternalIds(notes.sourceId, ["K-2", "K-3"]), elsewhere: await r.entries.findByExternalIds(uuidv7(), ["K-2"]),
    }));
    expect(found.byId.map((row) => row.id).sort()).toEqual([notes.a.entryId, notes.c.entryId].sort());
    expect(found.byExternalId.map((row) => row.id)).toEqual([notes.b.entryId]);
    expect(found.elsewhere).toEqual([]);
  });

  it("gives each note its next revision, and the links of that revision only", async () => {
    const write = (note: typeof notes.a, revisionNo: number, markdown: string) => ({ id: uuidv7(), documentId: note.documentId, revisionNo, title: "New", markdown, metadata: {}, contentHash: "c".repeat(64), createdBy: actor(), createdAt: new Date() });
    const edgesOf = async (documentId: string) => (await pool.query<{ target: string }[]>("SELECT target_text target FROM knowledge_document_links WHERE document_id = ? ORDER BY ordinal", [documentId])).map((row) => row.target);
    const marker = (documentId: string) => one<Row>("SELECT revision_id, link_count FROM knowledge_link_index WHERE document_id = ?", documentId);
    const [second, first] = [write(notes.a, 2, "[[x]]"), write(notes.b, 2, "Nothing.")];
    const third = write(notes.a, 3, "[[y]] and [[z]]");
    const links = (revision: typeof second) => ({ documentId: revision.documentId, revisionId: revision.id, links: extractDocumentLinks(revision.markdown) });
    await new MariaDbUnitOfWork(pool).run(async (r) => { await r.revisions.insert(second); });
    expect(await new MariaDbUnitOfWork(pool).read((r) => r.revisions.nextRevisionNumbers([notes.a.documentId, notes.b.documentId])))
      .toEqual(new Map([[notes.a.documentId, 3], [notes.b.documentId, 2]]));
    expect(await counted(async (r) => {
      await r.revisions.insertMany([third, first]);
      await r.documents.setCurrentRevisions([{ documentId: notes.a.documentId, revisionId: third.id }, { documentId: notes.b.documentId, revisionId: first.id }], actor());
    })).toBe(2);
    // The old edges, the markers, the new edges.
    expect(await counted((r) => r.links.replaceForDocuments([links(third), links(first)]))).toBe(3);
    const current = async (documentId: string) => (await one<{ current_revision_id: string }>("SELECT current_revision_id FROM knowledge_documents WHERE id = ?", documentId)).current_revision_id;
    expect([await current(notes.a.documentId), await current(notes.b.documentId), await current(notes.c.documentId)]).toEqual([third.id, first.id, notes.c.revisionId]);
    expect([await edgesOf(notes.a.documentId), await edgesOf(notes.b.documentId), await edgesOf(notes.c.documentId)]).toEqual([["y", "z"], [], ["a", "b"]]);
    expect(await marker(notes.a.documentId)).toEqual({ revision_id: third.id, link_count: 2 });
    expect(await marker(notes.b.documentId)).toEqual({ revision_id: first.id, link_count: 0 });
  });

  it("keeps an image's row when its content changes, and removes images of its own Source only", async () => {
    const other = await createSourceFixture(pool, { managed: true });
    const then = new Date("2026-12-30T10:00:00Z"), later = new Date("2026-12-30T11:00:00Z");
    const image = (sourceId: string, path: string, hash: string, at = then) => ({ id: uuidv7(), sourceId, sourcePath: path, mimeType: "image/png", contentHash: hash.repeat(64), metadata: { size: 1 }, createdAt: at, updatedAt: at });
    const [first, second, foreign] = [image(notes.sourceId, "1.png", "1"), image(notes.sourceId, "2.png", "2"), image(other.source.id, "1.png", "3")];
    expect(await counted((r) => r.assets.upsertMany([first, second, foreign]))).toBe(1);
    await new MariaDbUnitOfWork(pool).run((r) => r.assets.upsertMany([{ ...image(notes.sourceId, "1.png", "9", later), metadata: { size: 2 } }]));
    const stored = async (sourceId: string) => (await new MariaDbUnitOfWork(pool).read((r) => r.assets.listBySourceId(sourceId))).map(({ id, contentHash, metadata, createdAt, updatedAt }) => ({ id, contentHash, metadata, createdAt, updatedAt }));
    expect(await stored(notes.sourceId)).toEqual([
      { id: first.id, contentHash: "9".repeat(64), metadata: { size: 2 }, createdAt: then, updatedAt: later }, { id: second.id, contentHash: "2".repeat(64), metadata: { size: 1 }, createdAt: then, updatedAt: then },
    ]);
    expect(await counted((r) => r.assets.deleteMany(notes.sourceId, [first.id, second.id, foreign.id]))).toBe(1);
    expect(await stored(notes.sourceId)).toEqual([]);
    expect(await stored(other.source.id)).toHaveLength(1);
  });
});

it("locks the notes of one Source, and passes over an id that is not one of them", async () => {
  const other = await threeNotes();
  const locked = await new MariaDbUnitOfWork(pool).run((r) => r.documents.lockInSource(notes.sourceId, [notes.a.documentId, other.a.documentId, uuidv7(), notes.b.documentId]));
  expect(locked.map((document) => document.id).sort()).toEqual([notes.a.documentId, notes.b.documentId].sort());
  expect(locked[0]).toMatchObject({ sourceId: notes.sourceId, status: "ACTIVE" });
});

it.each<[string, (repositories: SourceRepositories, missing: string) => Promise<void>]>([
  ["a node's place", (r, missing) => r.tree.updatePlacements([{ nodeId: notes.a.treeNodeId, parentId: null, position: 5 }, { nodeId: missing, parentId: null, position: 6 }], actor())],
  ["a node's status", (r, missing) => r.tree.updateStatuses([notes.a.treeNodeId, missing], "ARCHIVED", actor())],
  ["a document's status", (r, missing) => r.documents.updateStatuses([notes.a.documentId, missing], "ARCHIVED", actor())],
  ["a document's revision", (r, missing) => r.documents.setCurrentRevisions([{ documentId: notes.a.documentId, revisionId: notes.a.revisionId }, { documentId: missing, revisionId: missing }], actor())],
  ["a revision of another document", (r) => r.documents.setCurrentRevisions([{ documentId: notes.a.documentId, revisionId: notes.b.revisionId }], actor())],
  ["an entry's path", (r, missing) => r.entries.updateLocators([{ entryId: notes.a.entryId, sourcePath: "x.md", contentHash: null }, { entryId: missing, sourcePath: "y.md", contentHash: null }], actor(), new Date())],
  ["an entry's external id", (r, missing) => r.entries.setExternalIds([{ entryId: notes.a.entryId, externalId: "x" }, { entryId: missing, externalId: "y" }], actor(), new Date())],
])("refuses a batch with a row that is not there: %s", async (_, write) => {
  await expect(new MariaDbUnitOfWork(pool).run((r) => write(r, uuidv7()))).rejects.toThrow();
  expect(await one<Row>("SELECT n.position, n.status, d.status document_status, d.current_revision_id, e.source_path, e.external_id FROM knowledge_tree_nodes n JOIN knowledge_documents d ON d.id = n.document_id JOIN source_entries e ON e.document_id = d.id WHERE d.id = ?", notes.a.documentId))
    .toEqual({ position: 1, status: "ACTIVE", document_status: "ACTIVE", current_revision_id: notes.a.revisionId, source_path: "a.md", external_id: null });
});

it("asks nothing of the database when there is nothing to write", async () => {
  expect(await counted(async (r) => {
    await r.tree.updatePlacements([], actor());
    await r.tree.updateStatuses([], "ARCHIVED", actor());
    expect(await r.documents.lockInSource(notes.sourceId, [])).toEqual([]);
    await r.documents.updateStatuses([], "ARCHIVED", actor());
    await r.documents.setCurrentRevisions([], actor());
    expect(await r.revisions.nextRevisionNumbers([])).toEqual(new Map());
    await r.links.replaceForDocuments([]);
    expect(await r.entries.findByIds([])).toEqual([]);
    expect(await r.entries.findByExternalIds(notes.sourceId, [])).toEqual([]);
    await r.entries.updateLocators([], actor(), new Date());
    await r.entries.setExternalIds([], actor(), new Date());
    await r.entries.updateStatuses(notes.sourceId, [], "ARCHIVED", actor(), new Date());
    await r.assets.upsertMany([]);
    await r.assets.deleteMany(notes.sourceId, []);
    expect(await r.importSnapshotEntries.findByUploadKeys(uuidv7(), [])).toEqual([]);
    await r.importSnapshotEntries.markMarkdownReceived([]);
  })).toBe(0);
});
