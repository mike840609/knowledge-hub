import { beforeEach, afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { LINK_EXTRACTOR_VERSION } from "@/modules/knowledge/domain/document-links";
import { reindexDocumentLinks } from "../../scripts/db/reindex-document-links";
import { resetLinkOwner, hubDocument, linkOwner, managedDocument, provisionLinkDatabase, reviseHubDocument, setupLinkScope } from "../fixtures/link-graph";

let pool: Pool;
let dispose: () => Promise<void>;
beforeEach(resetLinkOwner);
beforeAll(async () => {
  ({ pool, dispose } = await provisionLinkDatabase());
});
afterAll(async () => {
  await dispose();
});

async function snapshot(): Promise<{ index: unknown[]; links: unknown[] }> {
  const index = await pool.query<Record<string, unknown>[]>(
    "SELECT document_id, revision_id, extractor_version, link_count FROM knowledge_link_index ORDER BY document_id",
  );
  const links = await pool.query<Record<string, unknown>[]>("SELECT * FROM knowledge_document_links ORDER BY document_id, ordinal");
  return { index, links };
}

async function wipeIndex(): Promise<void> {
  await pool.query("DELETE FROM knowledge_document_links");
  await pool.query("DELETE FROM knowledge_link_index");
}

describe("db:reindex-document-links (graph spec §7.4)", () => {
  it("rebuilds exactly what the write path had indexed, from nothing", async () => {
    const scope = await setupLinkScope(pool);
    await hubDocument(pool, scope, "Hub A", "[[B]] and [c](c.md)\n\n[[D#Setup|d]]");
    await managedDocument(pool, scope, "notes/m.md", "M", "[x](../x.md#top) [[Y]]");
    await hubDocument(pool, scope, "Plain", "no links");
    const written = await snapshot();
    expect(written.index.length).toBeGreaterThanOrEqual(3);

    await wipeIndex();
    const result = await reindexDocumentLinks(pool, { batchSize: 2 });

    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.indexed).toBe(written.index.length);
    const rebuilt = await snapshot();
    // indexed_at is when it ran, so it is not part of the comparison; everything that says what the index means is.
    expect(rebuilt.index).toEqual(written.index);
    expect(rebuilt.links).toEqual(written.links);
  });

  it("is idempotent: a second run finds nothing to do", async () => {
    const scope = await setupLinkScope(pool);
    await hubDocument(pool, scope, "Once", "[[A]]");
    await wipeIndex();
    expect((await reindexDocumentLinks(pool)).indexed).toBeGreaterThan(0);
    const before = await snapshot();
    expect(await reindexDocumentLinks(pool)).toEqual({ indexed: 0, skipped: 0, failed: 0 });
    expect(await snapshot()).toEqual(before);
  });

  it("indexes archived documents too, so restoring one needs no index write", async () => {
    const scope = await setupLinkScope(pool);
    const { documentId } = await hubDocument(pool, scope, "Shelved", "[[A]]");
    await pool.query("UPDATE knowledge_documents SET status='ARCHIVED', archived_by=?, archived_at=NOW(6) WHERE id=?", [linkOwner.id, documentId]);
    await wipeIndex();
    await reindexDocumentLinks(pool);
    const rows = await pool.query<{ link_count: unknown }[]>("SELECT link_count FROM knowledge_link_index WHERE document_id = ?", [documentId]);
    expect(rows.map((row) => Number(row.link_count))).toEqual([1]);
  });

  it("passes over a document that fails and still repairs every one after it (deploy link reindex spec §2)", async () => {
    const scope = await setupLinkScope(pool);
    for (const title of ["F1", "F2", "F3"]) await hubDocument(pool, scope, title, `[[${title} target]]`);
    await wipeIndex();
    // The first document in the script's order fails every time, as a row the schema refused would.
    const [first] = await pool.query<{ id: string }[]>("SELECT MIN(id) AS id FROM knowledge_documents WHERE current_revision_id IS NOT NULL");
    await pool.query(
      `CREATE TRIGGER reindex_fails_one BEFORE INSERT ON knowledge_link_index FOR EACH ROW
       BEGIN IF NEW.document_id = ? THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'refused'; END IF; END`.replace("?", pool.escape(first.id)),
    );
    try {
      const result = await reindexDocumentLinks(pool, { batchSize: 1 });
      expect(result.failed).toBe(1);
      expect(result.indexed).toBeGreaterThanOrEqual(3);
      const [stale] = await pool.query<{ stale: unknown }[]>(
        "SELECT COUNT(*) AS stale FROM knowledge_documents d LEFT JOIN knowledge_link_index i ON i.document_id = d.id WHERE d.current_revision_id IS NOT NULL AND i.document_id IS NULL",
      );
      expect(Number(stale.stale)).toBe(1);
    } finally {
      await pool.query("DROP TRIGGER IF EXISTS reindex_fails_one");
    }
    // Once whatever refused it is gone, the next run repairs it.
    expect(await reindexDocumentLinks(pool)).toMatchObject({ indexed: 1, failed: 0 });
  });

  it("repairs rows extracted under older rules", async () => {
    const scope = await setupLinkScope(pool);
    const { documentId } = await hubDocument(pool, scope, "Old rules", "[[A]]");
    await pool.query("UPDATE knowledge_link_index SET extractor_version = 0 WHERE document_id = ?", [documentId]);
    const result = await reindexDocumentLinks(pool);
    expect(result.indexed).toBeGreaterThanOrEqual(1);
    const rows = await pool.query<{ extractor_version: unknown }[]>("SELECT extractor_version FROM knowledge_link_index WHERE document_id = ?", [documentId]);
    expect(Number(rows[0].extractor_version)).toBe(LINK_EXTRACTOR_VERSION);
  });

  it.each(["notes/b&#46;md#top", "notes/b&#37;2Emd#top", "notes/b.m%6&#52;#top"])("repairs a version-2 row that missed %s, then stays idempotent", async (href) => {
    const scope = await setupLinkScope(pool);
    const { documentId, revisionId } = await hubDocument(pool, scope, "Encoded link", `See [note](${href}).`);
    // Under extractor version 2 the prefilter skipped this document and stored no edge.
    await pool.query("DELETE FROM knowledge_document_links WHERE document_id = ?", [documentId]);
    await pool.query("UPDATE knowledge_link_index SET extractor_version = 2, link_count = 0 WHERE document_id = ?", [documentId]);

    const result = await reindexDocumentLinks(pool);
    expect(result.failed).toBe(0);
    expect(result.indexed).toBeGreaterThanOrEqual(1);
    const indexRows = await pool.query<Record<string, unknown>[]>(
      "SELECT revision_id, extractor_version, link_count FROM knowledge_link_index WHERE document_id = ?",
      [documentId],
    );
    expect(indexRows).toHaveLength(1);
    expect(indexRows[0].revision_id).toBe(revisionId);
    expect(Number(indexRows[0].extractor_version)).toBe(LINK_EXTRACTOR_VERSION);
    expect(Number(indexRows[0].link_count)).toBe(1);
    const edgeRows = await pool.query<Record<string, unknown>[]>(
      "SELECT ordinal, link_kind, target_text, target_fragment, display_text, line_no FROM knowledge_document_links WHERE document_id = ? ORDER BY ordinal",
      [documentId],
    );
    expect(edgeRows.map((row) => ({
      ordinal: Number(row.ordinal),
      kind: row.link_kind,
      target: row.target_text,
      fragment: row.target_fragment,
      display: row.display_text,
      line: Number(row.line_no),
    }))).toEqual([
      { ordinal: 0, kind: "PATH", target: "notes/b.md", fragment: "top", display: "note", line: 1 },
    ]);

    const beforeSecondRun = await snapshot();
    expect(await reindexDocumentLinks(pool)).toEqual({ indexed: 0, skipped: 0, failed: 0 });
    expect(await snapshot()).toEqual(beforeSecondRun);
  });

  it("never leaves an index describing an older revision than the one that is current, even racing a save", async () => {
    const scope = await setupLinkScope(pool);
    const documents = await Promise.all(Array.from({ length: 6 }, (_, index) => hubDocument(pool, scope, `Racing ${index}`, `[[Old ${index}]]`)));
    await wipeIndex();

    // Revise every document while the repair is walking them. Whichever gets a
    // document's lock first, the outcome must be the same: the index is for the
    // revision that ended up current.
    await Promise.all([
      reindexDocumentLinks(pool, { batchSize: 2 }),
      ...documents.map((doc, index) => reviseHubDocument(pool, doc.documentId, doc.revisionId, `Racing ${index}`, `[[New ${index}]]`)),
    ]);
    // A save that beat the repair to a document indexed itself; one the repair
    // reached first was then revised and indexed by that save. A final pass
    // settles anything left, and finds nothing wrong.
    await reindexDocumentLinks(pool);

    const rows = await pool.query<Record<string, unknown>[]>(
      `SELECT d.id, d.current_revision_id, i.revision_id, l.target_text
       FROM knowledge_documents d
       JOIN knowledge_link_index i ON i.document_id = d.id
       JOIN knowledge_document_links l ON l.document_id = d.id
       WHERE d.id IN (${documents.map(() => "?").join(", ")})`,
      documents.map((doc) => doc.documentId),
    );
    expect(rows).toHaveLength(documents.length);
    for (const row of rows) {
      expect(row.revision_id).toBe(row.current_revision_id);
      expect(String(row.target_text)).toMatch(/^New \d$/);
    }
  });
});
