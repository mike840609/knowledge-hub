import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { ApplyFolderImportService } from "@/modules/sources/application/apply-folder-import";
import { CreateFolderImportService } from "@/modules/sources/application/create-folder-import";
import { UploadFolderImportEntriesService } from "@/modules/sources/application/upload-folder-import-entries";
import { prepareReadingImport } from "../fixtures/folder-reading";
import { createSourceFixture, fixtureCaller, resetFixtureOwner } from "../fixtures/knowledge";
import { logStatements } from "../fixtures/statement-log";

/**
 * List read batching design, "Folder sync": Apply holds the Source and its Workspace for as long as it runs, so what it
 * costs may grow with the rows it changes, but not with a round trip for each of them.
 */
let pool: Pool;
let workspaceId: string;
beforeAll(async () => {
  resetFixtureOwner();
  pool = createDatabasePool(databaseConfig("test"));
  workspaceId = (await createSourceFixture(pool)).workspaceId;
});
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
type Vault = { files: { path: string; text: string }[]; images: { path: string; hash: string }[] };

/** A note, an image and a folder of their own for every number; each note links to the next one. */
function vault(numbers: readonly number[], { top = "area", body = "First words.", id = false, picture = "one" } = {}): Vault {
  return {
    files: numbers.map((n) => ({
      path: `${top}/topic-${n}/note-${n}.md`,
      text: `---\n${id ? `knowledge_id: note-${n}\n` : ""}tag: t${n}\n---\n# Note ${n}\n\n${body} See [[Note ${n + 1}]].\n`,
    })),
    images: numbers.map((n) => ({ path: `${top}/topic-${n}/picture-${n}.png`, hash: createHash("sha256").update(`${picture} ${n}`).digest("hex") })),
  };
}

/** The statements of one Apply. */
async function applied(sourceId: string | null, desired: Vault) {
  const snapshotId = await prepareReadingImport(uow(), workspaceId, sourceId, desired.files, desired.images);
  const log = logStatements(pool);
  const result = await new ApplyFolderImportService(new MariaDbUnitOfWork(log.pool)).apply(fixtureCaller(), snapshotId, await risksAccepted(snapshotId));
  if (result.kind !== "APPLIED") throw new Error("expected an applied sync");
  return { sourceId: result.sourceId, statements: log.statements };
}

/** Half a small vault gone asks for the source's name; the person here always gives it. */
async function risksAccepted(snapshotId: string) {
  const [row] = await pool.query<{ plan_hash: string; name: string | null }[]>(
    "SELECT i.plan_hash, s.name FROM source_import_snapshots i LEFT JOIN knowledge_sources s ON s.id = i.source_id WHERE i.id = ?", [snapshotId]);
  return row.name === null ? undefined : { planHash: row.plan_hash, sourceName: row.name };
}

/** One vault of `size` notes through everything a sync can do to it. */
async function yearOfSyncs(size: number) {
  const all = Array.from({ length: size }, (_, n) => n);
  const kept = all.slice(0, size / 3);
  const taken: Record<string, string[]> = {};
  let sourceId: string | null = null;
  const sync = async (situation: string, desired: Vault) => {
    const result = await applied(sourceId, desired);
    sourceId = result.sourceId;
    taken[situation] = result.statements;
  };
  await sync("the first import", vault(all));
  await sync("nothing changed", vault(all));
  await sync("every note and image edited", vault(all, { body: "Other words.", picture: "two" }));
  await sync("the top folder renamed", vault(all, { top: "zone", body: "Other words.", picture: "two" }));
  await sync("most notes, folders and images gone", vault(kept, { top: "zone", body: "Other words.", picture: "two" }));
  await sync("nothing changed beside archived notes", vault(kept, { top: "zone", body: "Other words.", picture: "two" }));
  await sync("the archived notes back", vault(all, { top: "zone", body: "Other words.", picture: "two" }));
  await sync("an id written into every note", vault(all, { top: "zone", body: "Other words.", picture: "two", id: true }));
  await sync("most notes gone again", vault(kept, { top: "zone", body: "Other words.", picture: "two", id: true }));
  await sync("the archived notes back under another folder, edited", vault(all, { top: "attic", body: "New words.", picture: "two", id: true }));
  return taken;
}

const SITUATIONS = [
  "the first import", "nothing changed", "every note and image edited", "the top folder renamed", "most notes, folders and images gone",
  "nothing changed beside archived notes", "the archived notes back", "an id written into every note", "most notes gone again",
  "the archived notes back under another folder, edited",
] as const;

/**
 * The one write of where nodes stand, left out when each stands where it stood. More notes can need it where few do not: an
 * archived note keeps a number among its siblings (Phase 2 design §23), and the numbers of the active ones can push it on.
 */
const PLACES = /^UPDATE knowledge_tree_nodes SET parent_id = CASE/;
const places = (statements: string[]) => statements.filter((statement) => PLACES.test(statement));
const others = (statements: string[]) => statements.filter((statement) => !PLACES.test(statement));

describe("one Apply", () => {
  let few: Record<string, string[]>, many: Record<string, string[]>;
  beforeAll(async () => { few = await yearOfSyncs(3); many = await yearOfSyncs(18); }, 60_000);

  it.each(SITUATIONS)("takes the same statements for 18 notes as for 3: %s", (situation) => {
    const counted = (statements: string[]) => {
      const times = new Map<string, number>();
      for (const statement of others(statements)) {
        const shape = statement.replace(/\?(, ?\?)*/g, "?…").replace(/(\(\?…\)(, ?)?)+/g, "(?…)").replace(/(WHEN \?… THEN \?… ?)+/g, "WHEN ?… THEN ?… ").slice(0, 110);
        times.set(shape, (times.get(shape) ?? 0) + 1);
      }
      return [...times].map(([shape, count]) => `${count} × ${shape}`);
    };
    expect(counted(many[situation])).toEqual(counted(few[situation]));
    expect(places(many[situation]).length).toBeLessThanOrEqual(1);
  });

  it("writes nothing to the notes or the tree when there is nothing to change", () => {
    const written = (statements: string[]) => statements.filter((statement) => /^(INSERT|UPDATE|DELETE)/.test(statement) && /knowledge_(tree_nodes|documents|revisions|link_index|document_links|assets)|source_entries/.test(statement));
    expect(written(many["nothing changed"])).toEqual([]);
    expect(written(others(many["nothing changed beside archived notes"]))).toEqual([]);
  });

  it("never reads a note's text to say what a sync changed", () => {
    // The plan and the integrity check read the staged notes. The Source's own notes are only read where one is about to be replaced.
    // LEFT(…) is the first words of a note called "Untitled", which the tree carries.
    expect(many["the top folder renamed"].filter((statement) => /(?<!LEFT\()r\.markdown/.test(statement))).toEqual([]);
  });
});

describe("one batch of an upload", () => {
  type File = { key: string; path: string; bytes: Uint8Array };
  const started = async (files: File[]) => (await new CreateFolderImportService(uow()).createInitial(fixtureCaller(), {
    workspaceId, sourceName: "Uploads", rootName: "uploads",
    manifest: files.map((file) => ({ uploadKey: file.key, relativePath: file.path, kind: "MARKDOWN" as const, size: file.bytes.byteLength })),
  })).snapshotId;

  async function uploaded(size: number) {
    const files = vault(Array.from({ length: size }, (_, n) => n)).files.map((file, n) => ({ key: `m${n}`, path: file.path, bytes: new TextEncoder().encode(file.text) }));
    const snapshotId = await started(files);
    const log = logStatements(pool);
    const upload = () => new UploadFolderImportEntriesService(new MariaDbUnitOfWork(log.pool)).upload(fixtureCaller(), {
      snapshotId, entries: files.map((file) => ({ uploadKey: file.key, bytes: file.bytes })),
    });
    expect(await upload()).toEqual({ accepted: size, idempotent: 0, diagnostics: [] });
    const first = log.statements.splice(0).length;
    // The browser sends a batch again when its answer was lost.
    expect(await upload()).toEqual({ accepted: 0, idempotent: size, diagnostics: [] });
    return { first, again: log.statements.length };
  }

  it("takes the same statements for 20 files as for 2, the first time and again", async () => {
    expect(await uploaded(20)).toEqual(await uploaded(2));
  });

  it("stores each file as it was sent, megabytes beside a few words, and no text for one that is not UTF-8", async () => {
    // 31 bytes a line, 5.6 MB in all: more than one statement, and more than one large file in a statement.
    const text = (lines: number, mark: string) => `${mark} “筆記” it's \\ %s \u{1F680}\r\n`.repeat(lines);
    const texts = [text(80_000, "a"), "Few words.", text(35_000, "b"), null, text(35_000, "c"), "", text(30_000, "d")];
    const files = texts.map((body, n) => ({ key: `k${n}`, path: `file-${n}.md`, bytes: body === null ? new Uint8Array([0x23, 0xc3, 0x28]) : new TextEncoder().encode(body) }));
    const snapshotId = await started(files);
    const result = await new UploadFolderImportEntriesService(uow()).upload(fixtureCaller(), { snapshotId, entries: files.map((file) => ({ uploadKey: file.key, bytes: file.bytes })) });
    expect(result).toMatchObject({ accepted: 7, idempotent: 0, diagnostics: [{ code: "INVALID_MARKDOWN_ENCODING", sourcePath: "file-3.md" }] });

    const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
    const stored = await uow().read((repositories) => repositories.importSnapshotEntries.listBySnapshotId(snapshotId));
    expect(stored.map(({ uploadKey, uploadStatus, rawMarkdown, sourceFileHash, diagnostics }) => ({ uploadKey, uploadStatus, text: rawMarkdown === null ? null : digest(rawMarkdown), sourceFileHash, diagnostics: diagnostics.length })))
      .toEqual(files.map((file, n) => ({ uploadKey: file.key, uploadStatus: "RECEIVED", text: texts[n] === null ? null : digest(texts[n]), sourceFileHash: digest(file.bytes), diagnostics: texts[n] === null ? 1 : 0 })));
  });
});
