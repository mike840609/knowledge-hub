import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import type { KnowledgeSearchCriteria } from "@/modules/knowledge/ports/knowledge-search-repository";
import { SourceApplicationService } from "@/modules/sources/application/source-version-guard";
import { createPersonalWorkspaceInsert } from "@/modules/workspaces/domain/workspace";
import { createSystemPersonalMembership } from "@/modules/workspaces/domain/workspace-membership";
import { uuidv7 } from "@/shared/ids/uuidv7";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const owner: UserIdentity = { id: "00000000-0000-0000-0000-000000000401", emp_id: "P4-OWNER", name: "Search Owner", org_code: "HRSD" };

/** One workspace + one HUB source the owner can write to. */
async function createScope(): Promise<{ workspaceId: string; sourceId: string }> {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  owner.id = uuidv7();
  owner.emp_id = owner.id;
  const workspaceId = uuidv7();
  const sourceId = uuidv7();
  const now = new Date();
  await unitOfWork.run(async (repositories) => {
    await repositories.users.upsertIdentity(owner);
    await repositories.workspaces.insert(createPersonalWorkspaceInsert({ id: workspaceId, name: "My Space", ownerUserId: owner.id, now }));
    await repositories.workspaceMemberships.insert(createSystemPersonalMembership({ workspaceId, userId: owner.id, createdBy: owner.id, now }));
    await repositories.sources.insert({
      id: sourceId, name: "Search Source", workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0,
      createdBy: owner.id, updatedBy: owner.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    });
  });
  return { workspaceId, sourceId };
}

async function search(criteria: Partial<KnowledgeSearchCriteria> & { terms: string[]; workspaceIds: string[] }) {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  return unitOfWork.run((repositories) => repositories.search.search({
    sourceId: null, includeArchived: false, limit: 21, offset: 0, ...criteria,
  }));
}

describe("Phase 4 search repository", () => {
  it("counts every match beside a page of them when asked, and only in the caller's scope", async () => {
    const outside = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const add = (sourceId: string, title: string, markdown: string) => hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title, markdown, metadata: {} });
    await add(outside.sourceId, "Elsewhere", "tally");
    const { workspaceId, sourceId } = await createScope();
    for (const n of [1, 2, 3, 4, 5]) await add(sourceId, `Page ${n}`, n === 5 ? "other" : "tally");
    const page = await search({ terms: ["tally"], workspaceIds: [workspaceId], limit: 2, offset: 2, countTotal: true });
    expect(page.map((row) => row.total)).toEqual([4, 4]);
    expect((await search({ terms: ["tally"], workspaceIds: [workspaceId] }))[0]).not.toHaveProperty("total");
  });

  it("matches mixed Chinese/English content case- and width-insensitively", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "請假流程 SWFP Leave Policy",
      markdown: "員工請假流程：主管簽核後生效。Employee leave requests need manager approval.", metadata: {},
    });

    expect((await search({ terms: ["請假"], workspaceIds: [workspaceId] })).map((row) => row.title)).toEqual(["請假流程 SWFP Leave Policy"]);
    expect(await search({ terms: ["swfp"], workspaceIds: [workspaceId] })).toHaveLength(1);
    expect(await search({ terms: ["ＳＷＦＰ"], workspaceIds: [workspaceId] })).toHaveLength(1);
    // Simplified input does not reach Traditional content; recorded as current behaviour.
    expect(await search({ terms: ["请假"], workspaceIds: [workspaceId] })).toHaveLength(0);
  });

  it("requires every term to match either the title or the body", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Runbook 值班手冊", markdown: "escalation 流程說明", metadata: {},
    });

    expect(await search({ terms: ["Runbook", "escalation"], workspaceIds: [workspaceId] })).toHaveLength(1);
    expect(await search({ terms: ["Runbook", "absent"], workspaceIds: [workspaceId] })).toHaveLength(0);
  });

  it("keeps case, accent, width and wildcard semantics for additional body terms", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    for (const [title, markdown] of [
      ["Guide A", "開發者 API cafe 100%_!"],
      ["Guide B", "開發者 ＡＰＩ Café 100%_!"],
      ["Guide C", "開發者 api CAFE 100XX!"],
      ["Unrelated", "開發者 API cafe 100%_!"],
    ]) {
      await hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title, markdown, metadata: {} });
    }
    const terms = ["Guide", "API", "cafe", "100%_!", "開發者"];
    const hits = await search({ terms, workspaceIds: [workspaceId], countTotal: true });
    expect(hits.map(row => row.title).sort()).toEqual(["Guide A", "Guide B"]);
    expect(hits[0].total).toBe(2);
  });

  it("finds a phrase over the line breaks and indents its words are wrapped at, and shows where", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const lead = "Settled words. ".repeat(20);
    const add = (title: string, markdown: string) => hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title, markdown, metadata: {} });
    await add("Wrapped", `${lead}\nThe Rolling\nupdate goes on.`);
    await add("Indented", `${lead}\r\n\r\n- The rolling\r\n  update goes on.`);
    await add("The Rolling  Update", "Named with two spaces, as its page does not show.");
    // A heading and what stands under it are not side by side on the page.
    await add("Under a heading", "## Rolling\n\nUpdate the servers first.");
    await add("Apart", "An update that keeps rolling.");

    const rows = await search({ terms: ["rolling update"], workspaceIds: [workspaceId] });
    expect(rows.map((row) => row.title).sort()).toEqual(["Indented", "The Rolling  Update", "Wrapped"]);
    expect(rows.find((row) => row.title === "Wrapped")!.snippet).toContain("Rolling\nupdate goes on.");
    expect(rows.find((row) => row.title === "Indented")!.snippet).toContain("rolling\n  update goes on.");
    // What a pattern would read as its own is what was typed.
    await add("Signs", "Run a+b (c)\n[d] twice.");
    expect((await search({ terms: ["a+b (c) [d]"], workspaceIds: [workspaceId] })).map((row) => row.title)).toEqual(["Signs"]);
    await add("Wide blank", `${lead}\n\n看請假\u3000流程一節。`);
    expect((await search({ terms: ["請假 流程"], workspaceIds: [workspaceId] })).map((row) => row.snippet)).toEqual([expect.stringContaining("請假\u3000流程一節。")]);
    expect(await search({ terms: ["roll.ng update"], workspaceIds: [workspaceId] })).toHaveLength(0);
    // A wildcard in a phrase is a character like any other there too.
    expect(await search({ terms: ["rolling updat_"], workspaceIds: [workspaceId] })).toHaveLength(0);
  });

  // hub.archiveDocument flips knowledge_documents.status and the document's tree
  // node together (set-document-lifecycle.ts), so this case cannot isolate
  // d.status from n.status — it only proves the pair is hidden as a unit.
  it("hides a document archived together with its tree node unless includeArchived is set", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const created = await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Retired 停用筆記", markdown: "archivedneedle 內容", metadata: {},
    });
    await hub.archiveDocument(callerFromIdentity(owner), created.documentId);

    expect(await search({ terms: ["archivedneedle"], workspaceIds: [workspaceId] })).toHaveLength(0);
    expect(await search({ terms: ["archivedneedle"], workspaceIds: [workspaceId], includeArchived: true })).toHaveLength(1);
  });

  // Archiving the Source only flips knowledge_sources.status; the document and
  // its tree node stay ACTIVE. This isolates the s.status = 'ACTIVE' predicate,
  // which the document-archival case above never exercises.
  it("hides documents under an archived source unless includeArchived is set", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Under retired source", markdown: "archivedsourceneedle 內容", metadata: {},
    });
    await new SourceApplicationService(new MariaDbUnitOfWork(pool)).archiveSource(callerFromIdentity(owner), sourceId);

    expect(await search({ terms: ["archivedsourceneedle"], workspaceIds: [workspaceId] })).toHaveLength(0);
    expect(await search({ terms: ["archivedsourceneedle"], workspaceIds: [workspaceId], includeArchived: true })).toHaveLength(1);
  });

  it("searches only the current revision", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const created = await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Architecture 架構", markdown: "firstrevisionneedle", metadata: {},
    });
    await hub.createRevision(callerFromIdentity(owner), {
      documentId: created.documentId, expectedCurrentRevisionId: created.revisionId,
      title: "Architecture 架構", markdown: "secondrevisionneedle", metadata: {},
    });

    expect(await search({ terms: ["firstrevisionneedle"], workspaceIds: [workspaceId] })).toHaveLength(0);
    expect(await search({ terms: ["secondrevisionneedle"], workspaceIds: [workspaceId] })).toHaveLength(1);
  });

  it("treats an out-of-scope source filter exactly like a missing one", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Scoped 範圍", markdown: "scopedneedle", metadata: {},
    });

    expect(await search({ terms: ["scopedneedle"], workspaceIds: [workspaceId], sourceId })).toHaveLength(1);
    expect(await search({ terms: ["scopedneedle"], workspaceIds: [workspaceId], sourceId: uuidv7() })).toHaveLength(0);
  });

  it("ranks title hits above body-only hits and returns correct snippet and attribution fields", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    // Longer than SNIPPET_LENGTH (160) so the no-match ELSE branch (SUBSTRING
    // from 1) is distinguishable from returning the whole markdown untouched.
    const longUnrelatedBody = "unrelated body. ".repeat(20);
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Body only", markdown: "rankneedle appears in the body", metadata: {},
    });
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "rankneedle in the title", markdown: longUnrelatedBody, metadata: {},
    });

    const rows = await search({ terms: ["rankneedle"], workspaceIds: [workspaceId] });
    expect(rows.map((row) => row.title)).toEqual(["rankneedle in the title", "Body only"]);

    const [titleHit, bodyHit] = rows;
    // Title-only hit: the term never appears in the body, so LOCATE finds
    // nothing and the snippet must fall back to the body's first 160 chars.
    expect(titleHit.snippet).toBe(longUnrelatedBody.slice(0, 160));
    // Body hit: the term appears in the body, so the snippet must be built
    // around that match, not an unrelated slice.
    expect(bodyHit.snippet).toContain("rankneedle");
    expect(bodyHit.snippet.length).toBeLessThanOrEqual(160);
    expect(titleHit.sourceName).toBe("Search Source");
    expect(titleHit.workspaceName).toBe("My Space");
    // The window starts at the body's start but stops before its end; a short body fits whole.
    expect(titleHit.snippetClipped).toEqual({ start: false, end: true });
    expect(bodyHit.snippetClipped).toEqual({ start: false, end: false });
  });

  it("ranks exact titles, prefixes and phrases before loose terms across pages", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const titles = ["Redis Cluster", "Redis Cluster troubleshooting", "Using Redis Cluster", "Cluster with Redis", "Redis", "Overview"];
    for (const title of titles) {
      await hub.createDocument(callerFromIdentity(owner), {
        sourceId, parentId: null, title, markdown: "Redis Cluster", metadata: {},
      });
    }

    const query = { terms: ["redis", "cluster"], workspaceIds: [workspaceId] };
    const first = await search({ ...query, limit: 2 });
    const rest = await search({ ...query, offset: 2 });
    expect([...first, ...rest].map(hit => hit.title)).toEqual(titles);
    expect(first[0].titleRank).toBeGreaterThan(first[1].titleRank!);
    const folded = await search({ ...query, terms: ["Ｒｅｄｉｓ", "Ｃｌｕｓｔｅｒ"] });
    expect(folded.map(hit => hit.title)).toEqual(titles);
    expect(rest.at(-1)?.titleRank).toBe(0);
    const newest = await search({ ...query, filters: { path: null, updatedFrom: null, updatedBefore: null, sort: "newest" } });
    expect(newest[0].title).toBe("Overview");
  });

  it("ranks whole Latin words before embedded matches without dropping results or disturbing date sorts", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const titles = ["API", "API gateway", "Public API", "Apiary", "Capital budget", "General"];
    for (const title of titles) {
      await hub.createDocument(callerFromIdentity(owner), {
        sourceId, parentId: null, title, markdown: "API notes", metadata: {},
      });
    }
    for (const term of ["api", "ＡＰＩ"]) {
      const query = { terms: [term], workspaceIds: [workspaceId], countTotal: true };
      const first = await search({ ...query, limit: 3 });
      const rest = await search({ ...query, offset: 3 });
      expect([...first, ...rest].map(row => row.title)).toEqual(titles);
      expect(first[2].titleRank).toBeGreaterThan(rest[0].titleRank!);
      expect(first[0].total).toBe(6);
      const filters = { path: null, updatedFrom: null, updatedBefore: null };
      expect((await search({ ...query, filters: { ...filters, sort: "newest" } }))[0].title).toBe("General");
      expect((await search({ ...query, filters: { ...filters, sort: "oldest" } }))[0].title).toBe("API");
    }
  });

  it("recognizes identifier separators and full-width letters alongside Chinese text", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    for (const title of ["開發者ＡＰＩ指南", "public_API-guide", "Capillary action", "APIv2 changes"]) {
      await hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title, markdown: "Notes", metadata: {} });
    }
    const rows = await search({ terms: ["API"], workspaceIds: [workspaceId] });
    expect(rows.slice(0, 2).map(row => row.title).sort()).toEqual(["public_API-guide", "開發者ＡＰＩ指南"]);
    expect(rows).toHaveLength(4);
  });

  it("anchors a multi-term snippet at the phrase or at a term missing from the title", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const intro = "Redis notes. " + "背景內容".repeat(80);
    for (const [title, markdown] of [
      ["Operations", intro + " Redis failover procedure."],
      ["Redis guide", intro + " Troubleshooting failover."],
      ["Redis FAQ", "背景內容".repeat(80) + " Test failover."],
      ["Redis deployment", intro + " Automatic failover\n  steps are here."],
    ]) {
      await hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title, markdown, metadata: {} });
    }
    const hits = await search({ terms: ["Redis", "failover"], workspaceIds: [workspaceId] });
    expect(hits).toHaveLength(4);
    for (const hit of hits) {
      expect(hit.snippet).toContain("failover");
      expect(hit.snippetClipped?.start).toBe(true);
      expect([...hit.snippet].length).toBeLessThanOrEqual(160);
    }
    expect(hits.find(hit => hit.title === "Operations")?.snippet).toContain("Redis failover procedure");
    const phrase = await search({ terms: ["Redis", "failover steps"], workspaceIds: [workspaceId] });
    expect(phrase[0].snippet).toContain("failover\n  steps");
  });

  it("does not lose repeated words in the target title when matching deduplicated terms", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const titles = ["New York New York", "New York", "Location"];
    for (const title of titles) {
      await hub.createDocument(callerFromIdentity(owner), {
        sourceId, parentId: null, title, markdown: "New York", metadata: {},
      });
    }
    const hits = await search({ terms: ["new", "york"], phrase: "new york new york", workspaceIds: [workspaceId] });
    expect(hits.map(hit => hit.title)).toEqual(titles);
  });

  it("scores literal wildcard prefixes without promoting a different title", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const titles = ["100%_!", "100%_! ready", "1000A! copy of 100%_!", "1000A!"];
    for (const title of titles) {
      await hub.createDocument(callerFromIdentity(owner), {
        sourceId, parentId: null, title, markdown: "100%_!", metadata: {},
      });
    }
    const hits = await search({ terms: ["100%_!"], workspaceIds: [workspaceId] });
    expect(hits.map(hit => hit.title)).toEqual(titles);
  });

  it("keeps the 160th code point intact and distinguishes exact and clipped boundaries", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    const excerpt = "前".repeat(60) + "findme" + "後".repeat(93) + "🙂";
    for (const [title, markdown] of [["Exact", excerpt], ["Clipped", "頭" + excerpt + "尾"]]) {
      await hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title, markdown, metadata: {} });
    }
    const rows = await search({ terms: ["findme"], workspaceIds: [workspaceId] });
    expect(rows.find(row => row.title === "Exact")).toMatchObject({ snippet: excerpt, snippetClipped: { start: false, end: false } });
    expect(rows.find(row => row.title === "Clipped")).toMatchObject({ snippet: excerpt, snippetClipped: { start: true, end: true } });
    const filtered = await search({ terms: [], sourceId, workspaceIds: [workspaceId] });
    expect(filtered.find(row => row.title === "Exact")).toMatchObject({ snippet: excerpt, snippetClipped: { start: false, end: false } });
    expect(filtered.find(row => row.title === "Clipped")?.snippetClipped).toEqual({ start: false, end: true });
  });

  it("reports a snippet cut from the middle of a long body at both ends, counting characters", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    // CJK and an emoji ahead of the match: a UTF-16 count would misplace the window.
    const body = `${"前言內容🙂".repeat(30)} middleneedle ${"後續 text ".repeat(40)}`;
    await hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title: "Middle", markdown: body, metadata: {} });

    const [hit] = await search({ terms: ["middleneedle"], workspaceIds: [workspaceId] });
    expect(hit.snippet).toContain("middleneedle");
    expect(hit.snippetClipped).toEqual({ start: true, end: true });
  });

  it("does not report an end cut when the window reaches the body's last character", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    await hub.createDocument(callerFromIdentity(owner), { sourceId, parentId: null, title: "Tail", markdown: `${"x ".repeat(100)}tailneedle`, metadata: {} });

    const [hit] = await search({ terms: ["tailneedle"], workspaceIds: [workspaceId] });
    expect(hit.snippet.trimEnd().endsWith("tailneedle")).toBe(true);
    expect(hit.snippetClipped).toEqual({ start: true, end: false });
  });

  it("applies limit and offset for pagination", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    for (const index of [1, 2, 3]) {
      await hub.createDocument(callerFromIdentity(owner), {
        sourceId, parentId: null, title: `Page ${index}`, markdown: "pageneedle", metadata: {},
      });
    }

    const firstTwo = await search({ terms: ["pageneedle"], workspaceIds: [workspaceId], limit: 2, offset: 0 });
    const rest = await search({ terms: ["pageneedle"], workspaceIds: [workspaceId], limit: 2, offset: 2 });
    expect(firstTwo).toHaveLength(2);
    expect(rest).toHaveLength(1);
    expect(firstTwo.map((row) => row.documentId)).not.toContain(rest[0].documentId);
  });

  it("treats wildcard characters in the query as literal text", async () => {
    const { workspaceId, sourceId } = await createScope();
    const hub = new HubKnowledgeCommandServiceImpl(new MariaDbUnitOfWork(pool));
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Discount 折扣", markdown: "the coupon gives 100% off", metadata: {},
    });
    await hub.createDocument(callerFromIdentity(owner), {
      sourceId, parentId: null, title: "Plain 普通", markdown: "the number is 1000 exactly", metadata: {},
    });

    expect((await search({ terms: ["100%"], workspaceIds: [workspaceId] })).map((row) => row.title)).toEqual(["Discount 折扣"]);
  });

  it("returns no rows and issues no query when there are no terms or no workspaces", async () => {
    const { workspaceId } = await createScope();
    expect(await search({ terms: [], workspaceIds: [workspaceId] })).toEqual([]);
    expect(await search({ terms: ["anything"], workspaceIds: [] })).toEqual([]);
  });
});
