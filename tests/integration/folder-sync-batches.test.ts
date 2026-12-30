import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { ApplyFolderImportService } from "@/modules/sources/application/apply-folder-import";
import { prepareReadingImport } from "../fixtures/folder-reading";
import { createSourceFixture, fixtureCaller, resetFixtureOwner } from "../fixtures/knowledge";

/**
 * Apply writes a sync's changes in batches (list read batching design, "Folder sync"). What it leaves must be what the
 * same changes leave when each has a sync of its own, and what a first import of the same folder shows.
 */
let pool: Pool;
let workspaceId: string;
beforeAll(async () => {
  resetFixtureOwner();
  pool = createDatabasePool(databaseConfig("test"));
  workspaceId = (await createSourceFixture(pool)).workspaceId;
});
afterAll(async () => { await pool.end(); });

type Note = { body: string; id: string | null; links: string[] };
type Vault = { notes: Map<string, Note>; images: Map<string, string> };
const copy = (vault: Vault): Vault => ({ notes: new Map(vault.notes), images: new Map(vault.images) });
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const inside = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

async function sync(sourceId: string | null, vault: Vault): Promise<string> {
  const uow = new MariaDbUnitOfWork(pool);
  const snapshotId = await prepareReadingImport(uow, workspaceId, sourceId,
    [...vault.notes].map(([path, note]) => ({ path, text: `---\n${note.id ? `knowledge_id: ${note.id}\n` : ""}about: ${nameOf(path).length}\n---\n${note.body}\n\n${note.links.map((link) => `See ${link}.`).join("\n")}\n` })),
    [...vault.images].map(([path, picture]) => ({ path, hash: digest(picture) })));
  const [row] = await pool.query<{ plan_hash: string; name: string | null }[]>(
    "SELECT i.plan_hash, s.name FROM source_import_snapshots i LEFT JOIN knowledge_sources s ON s.id = i.source_id WHERE i.id = ?", [snapshotId]);
  const result = await new ApplyFolderImportService(uow).apply(fixtureCaller(), snapshotId, row.name === null ? undefined : { planHash: row.plan_hash, sourceName: row.name });
  if (result.kind !== "APPLIED") throw new Error("expected an applied sync");
  return result.sourceId;
}

type NodeRow = { id: string; parent_id: string | null; position: number | bigint; status: string; name: string | null; source_path: string; entry_status: string; entry_type: string; external_id: string | null; entry_hash: string | null; document_status: string | null; title: string | null; markdown: string | null; metadata: string | null; revision_hash: string | null; revisions: number | bigint; indexed: number | bigint; links: string | null };

/** Everything a reader or a later sync can tell about a Source, without its generated ids. */
async function shapeOf(sourceId: string) {
  const rows = await pool.query<NodeRow[]>(
    `SELECT n.id, n.parent_id, n.position, n.status, n.name, e.source_path, e.status entry_status, e.entry_type, e.external_id, e.content_hash entry_hash,
            d.status document_status, r.title, r.markdown, r.metadata, r.content_hash revision_hash,
            (SELECT COUNT(*) FROM knowledge_revisions x WHERE x.document_id = d.id) revisions,
            (SELECT COUNT(*) FROM knowledge_link_index i WHERE i.document_id = d.id AND i.revision_id = d.current_revision_id) indexed,
            (SELECT GROUP_CONCAT(l.ordinal, ' ', l.link_kind, ' ', l.target_text, ' ', l.line_no ORDER BY l.ordinal SEPARATOR ', ') FROM knowledge_document_links l WHERE l.document_id = d.id) links
       FROM knowledge_tree_nodes n JOIN source_entries e ON e.tree_node_id = n.id AND e.source_id = n.source_id
       LEFT JOIN knowledge_documents d ON d.id = n.document_id LEFT JOIN knowledge_revisions r ON r.id = d.current_revision_id
      WHERE n.source_id = ? ORDER BY n.parent_id, n.position, n.id`, [sourceId]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const groups = new Map<string | null, typeof rows>();
  for (const row of rows) groups.set(row.parent_id, [...groups.get(row.parent_id) ?? [], row]);
  // One sibling group is numbered 0..n-1 over all its members, archived ones too (Phase 2 design §23).
  for (const group of groups.values()) expect(group.map((row) => Number(row.position))).toEqual(group.map((_, index) => index));
  const nodes = rows.map((row) => ({
    path: row.source_path, under: row.parent_id === null ? null : byId.get(row.parent_id)!.source_path, status: row.status, entry: row.entry_status, id: row.external_id,
    ...(row.entry_type === "FOLDER" ? { folder: row.name } : {
      document: row.document_status, title: row.title, markdown: row.markdown, metadata: row.metadata, revisions: Number(row.revisions), indexed: Number(row.indexed), links: row.links, hashed: row.entry_hash === row.revision_hash,
    }),
    // Among the siblings a reader sees; where an archived one sits between them depends on when it was archived.
    place: row.status === "ACTIVE" ? groups.get(row.parent_id)!.filter((sibling) => sibling.status === "ACTIVE").indexOf(row) : null,
  })).sort((left, right) => (left.path < right.path ? -1 : 1));
  const images = await pool.query<{ source_path: string; content_hash: string }[]>("SELECT source_path, content_hash FROM knowledge_assets WHERE source_id = ? ORDER BY source_path", [sourceId]);
  return { nodes, images: images.map((image) => ({ ...image })) };
}
type Shape = Awaited<ReturnType<typeof shapeOf>>;

/** What a reader sees: no archived pages, and no history. */
const visible = (shape: Shape) => ({ nodes: shape.nodes.filter((node) => node.status === "ACTIVE").map((node) => ({ ...node, revisions: undefined })), images: shape.images });

/** Folders, notes and images, and one change for each of the notes: every kind of change a sync knows. */
function story(seed: number) {
  let state = seed;
  const next = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)];
  const folders = ["", "a", "a/b", "a/c", "d", "d/e/f"];
  const start: Vault = { notes: new Map(), images: new Map() };
  for (let n = 0; n < 18; n += 1) start.notes.set(inside(pick(folders), `note-${String(n).padStart(2, "0")}.md`), { body: `# Note ${n}\n\nText ${n} of story ${seed}.`, id: n % 3 === 0 ? `id-${n}` : null, links: next() < 0.6 ? [`[[Note ${n + 1}]]`, `[x](note-${n}.md)`] : [] });
  for (let n = 0; n < 6; n += 1) start.images.set(inside(pick(folders), `picture-${n}.png`), `picture ${n}`);
  const changes: ((vault: Vault) => void)[] = [];
  const moved = (from: string, to: string, edit: (note: Note) => Note = (note) => note) => changes.push((vault) => { const note = vault.notes.get(from)!; vault.notes.delete(from); vault.notes.set(to, edit(note)); });
  const elsewhere = () => pick([...folders, "new", "new/deeper", "d/e"]);
  for (const [path, note] of start.notes) {
    const edited = (old: Note): Note => ({ ...old, body: `${old.body}\n\nAdded.`, links: [...old.links, "[[Added]]"] });
    const kind = pick(["keep", "edit", "rename", "move", "move and edit", "remove", "give an id"]);
    if (kind === "edit") changes.push((vault) => vault.notes.set(path, edited(note)));
    if (kind === "rename") moved(path, inside(folderOf(path), `renamed-${nameOf(path)}`));
    if (kind === "move") moved(path, inside(elsewhere(), `moved-${nameOf(path)}`));
    // Without an id, a note with another path and other words is another note.
    if (kind === "move and edit") moved(path, inside(elsewhere(), `moved-${nameOf(path)}`), note.id ? edited : undefined);
    if (kind === "remove") changes.push((vault) => vault.notes.delete(path));
    if (kind === "give an id") changes.push((vault) => vault.notes.set(path, { ...note, id: note.id ?? `given-${nameOf(path)}` }));
  }
  for (let n = 0; n < 4; n += 1) { const path = inside(elsewhere(), `fresh-${n}.md`); changes.push((vault) => vault.notes.set(path, { body: `# Fresh ${n}\n\nNew in story ${seed}.`, id: n % 2 ? `fresh-${n}` : null, links: ["[[Note 1]]"] })); }
  for (const path of start.images.keys()) { const kind = pick(["keep", "replace", "remove", "add"]); changes.push((vault) => { if (kind === "replace") vault.images.set(path, `${path} again`); if (kind === "remove") vault.images.delete(path); if (kind === "add") vault.images.set(`${path}.more.png`, path); }); }
  for (let at = changes.length - 1; at > 0; at -= 1) { const other = Math.floor(next() * (at + 1)); [changes[at], changes[other]] = [changes[other], changes[at]]; }
  return { start, changes };
}

describe("one sync of many changes", () => {
  it.each([1, 2, 3])("leaves what one sync for each change leaves, and shows what a first import of the folder shows (story %i)", async (seed) => {
    const { start, changes } = story(seed);
    const together = await sync(null, start), oneByOne = await sync(null, start);
    expect(await shapeOf(together)).toEqual(await shapeOf(oneByOne));
    const vault = copy(start);
    for (const change of changes) { change(vault); await sync(oneByOne, vault); }
    await sync(together, vault);
    const left = await shapeOf(together);
    expect(left).toEqual(await shapeOf(oneByOne));
    expect(visible(left)).toEqual(visible(await shapeOf(await sync(null, vault))));
    // The comparison is not of two empty things: pages were revised, archived, and kept their identity.
    expect(left.nodes.some((node) => "revisions" in node && node.revisions === 2)).toBe(true);
    expect(left.nodes.some((node) => node.status === "ARCHIVED" && node.entry === "ARCHIVED")).toBe(true);
    // And back again: everything archived returns, everything new goes. An id once given to a note stays (Phase 2 design §9.2).
    const back: Vault = { ...start, notes: new Map([...start.notes].map(([path, note]) => [path, { ...note, id: vault.notes.get(path)?.id ?? note.id }])) };
    await sync(together, back);
    expect(visible(await shapeOf(together))).toEqual(visible(await shapeOf(await sync(null, back))));
  }, 60_000);

  it("does not depend on how many rows one statement takes", async () => {
    const many = (folder: string, count: number, words: string): Vault => ({
      notes: new Map(Array.from({ length: count }, (_, n) => [`${folder}/part-${n % 230}/note-${String(n).padStart(3, "0")}.md`, { body: `# Note ${n}\n\n${words} ${n}.`, id: `id-${n}`, links: [`[[Note ${n + 1}]]`, "[[Everyone]]"] }])),
      images: new Map(Array.from({ length: count }, (_, n) => [`${folder}/picture-${n}.png`, `${words} ${n}`])),
    });
    const sourceId = await sync(null, many("old", 460, "First"));
    for (const vault of [many("new", 460, "Second"), many("new", 1, "Second"), many("old", 460, "Third")]) {
      await sync(sourceId, vault);
      const shape = await shapeOf(sourceId);
      expect(visible(shape)).toEqual(visible(await shapeOf(await sync(null, vault))));
      expect(shape.nodes.filter((node) => "title" in node)).toHaveLength(460);
    }
  }, 120_000);
});
