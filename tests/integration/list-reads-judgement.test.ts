import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { ListReads } from "@/modules/knowledge/application/internal/list-reads";
import { openNamedTarget } from "@/modules/knowledge/application/internal/named-share-judgement";
import type { DocumentShareLink, ShareLinkTarget } from "@/modules/knowledge/domain/document-share-link";
import type { KnowledgeRepositories } from "@/modules/knowledge/ports/unit-of-work";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { logStatements } from "../fixtures/statement-log";

/**
 * List read batching design, "One judgement": a list judges its links from rows read together. Whatever state a link is
 * in, that says what judging it alone, from the database, says; and it takes no further statement.
 */
let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const NOW = new Date("2026-12-30T09:00:00.000Z");
const before = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
const uow = () => new MariaDbUnitOfWork(pool);

async function person(name: string) {
  const id = uuidv7();
  const identity = { id, emp_id: `JUDGE-${id}`, name, org_code: "JUDGE" };
  await uow().run(r => r.users.upsertIdentity(identity));
  const caller = callerFromIdentity(identity);
  const { workspace } = await new PersonalWorkspaceService(uow()).ensurePersonalWorkspace(id);
  return { id, caller, workspaceId: workspace.id, sourceId: await ensureDefaultHubSource(uow(), caller, workspace.id) };
}
type Person = Awaited<ReturnType<typeof person>>;

async function world() {
  const hub = new HubKnowledgeCommandServiceImpl(uow());
  const folder = async (owner: Person, name: string, parentId: string | null = null) => (await hub.createFolder(owner.caller, { sourceId: owner.sourceId, parentId, name })).treeNodeId;
  const document = async (owner: Person, title: string, parentId: string | null = null) => (await hub.createDocument(owner.caller, { sourceId: owner.sourceId, parentId, title, markdown: "Body.", metadata: {} })).documentId;
  const link = async (owner: Person, target: ShareLinkTarget, more: Partial<DocumentShareLink> & { recipients?: string[] } = {}) => {
    const { recipients, ...state } = more;
    const made: DocumentShareLink = {
      id: uuidv7(), target, token: randomUUID(), label: null, audience: recipients ? "NAMED" : "LINK", createdBy: owner.id, createdAt: before(600),
      expiresAt: recipients ? null : before(-600), revokedBy: null, revokedAt: null, ...state,
    };
    await uow().run(async r => { await r.shareLinks.insert(made); await r.shareLinks.insertRecipients(made.id, recipients ?? [], owner.id, before(600)); });
    return made;
  };
  const owner = await person("Owner"), reader = await person("Reader"), stranger = await person("Stranger");
  const team = await folder(owner, "Team"), inner = await folder(owner, "Inner", team), shut = await folder(owner, "Shut", team);
  const inside = await document(owner, "Inside", inner), outside = await document(owner, "Outside"), hidden = await document(owner, "Under an archived folder", shut), archived = await document(owner, "Archived");
  // The Hub refuses to archive a folder that still holds a page; the chain rule stands for one that is anyway.
  await uow().run(r => r.tree.updateStatus(shut, "ARCHIVED", owner.id));
  await hub.archiveDocument(owner.caller, archived);
  // Whole spaces that are closed in one way each, with a document of their own.
  const closedSource = await person("Closed source"), closedSpace = await person("Closed space"), leftSpace = await person("Left space");
  const inClosedSource = await document(closedSource, "In a closed source"), inClosedSpace = await document(closedSpace, "In a closed space"), inLeftSpace = await document(leftSpace, "In a left space");
  await uow().run(r => r.sources.updateStatus(closedSource.sourceId, "ARCHIVED", closedSource.id));
  await pool.query("UPDATE workspaces SET lifecycle_state='ARCHIVED', archived_by=?, archived_at=NOW(6) WHERE id=?", [closedSpace.id, closedSpace.workspaceId]);
  await pool.query("DELETE FROM workspace_memberships WHERE workspace_id=? AND user_id=?", [leftSpace.workspaceId, leftSpace.id]);
  const onDocument = (documentId: string): ShareLinkTarget => ({ kind: "DOCUMENT", documentId });
  const onFolder = (folderNodeId: string): ShareLinkTarget => ({ kind: "FOLDER", folderNodeId });
  const onSource = (sourceId: string): ShareLinkTarget => ({ kind: "SOURCE", sourceId });
  return { owner, reader, stranger, team, shut, inside, outside, hidden, archived, closedSource, closedSpace, leftSpace, inClosedSource, inClosedSpace, inLeftSpace, link, onDocument, onFolder, onSource };
}
type World = Awaited<ReturnType<typeof world>>;
type Case = { link: DocumentShareLink; documentId: string };

/** For each viewer, whether the link opens on the document it is asked about. */
type Opens = { reader: boolean; stranger: boolean; owner: boolean; nobody: boolean };
const everyone: Opens = { reader: true, stranger: true, owner: true, nobody: true };
const noOne: Opens = { reader: false, stranger: false, owner: false, nobody: false };
const named: Opens = { reader: true, stranger: false, owner: true, nobody: false };

const cases: Array<[string, Opens, (w: World) => Promise<Case>]> = [
  ["an open document link", everyone, async w => ({ link: await w.link(w.owner, w.onDocument(w.inside)), documentId: w.inside })],
  ["a document link asked about another document", noOne, async w => ({ link: await w.link(w.owner, w.onDocument(w.inside)), documentId: w.outside })],
  ["a revoked link", noOne, async w => ({ link: await w.link(w.owner, w.onDocument(w.inside), { revokedAt: before(5), revokedBy: w.owner.id }), documentId: w.inside })],
  ["an expired link", noOne, async w => ({ link: await w.link(w.owner, w.onDocument(w.inside), { expiresAt: before(5) }), documentId: w.inside })],
  ["a link on an archived document", noOne, async w => ({ link: await w.link(w.owner, w.onDocument(w.archived)), documentId: w.archived })],
  ["a named link", named, async w => ({ link: await w.link(w.owner, w.onDocument(w.inside), { recipients: [w.reader.id] }), documentId: w.inside })],
  ["a folder link on a document two folders down", everyone, async w => ({ link: await w.link(w.owner, w.onFolder(w.team)), documentId: w.inside })],
  ["a folder link on a document outside the folder", noOne, async w => ({ link: await w.link(w.owner, w.onFolder(w.team)), documentId: w.outside })],
  ["a folder link on a document under an archived folder", noOne, async w => ({ link: await w.link(w.owner, w.onFolder(w.team)), documentId: w.hidden })],
  ["a link on an archived folder", noOne, async w => ({ link: await w.link(w.owner, w.onFolder(w.shut)), documentId: w.hidden })],
  ["a folder link on a document of someone else", noOne, async w => ({ link: await w.link(w.owner, w.onFolder(w.team)), documentId: w.inLeftSpace })],
  ["a folder link on a document that is not there", noOne, async w => ({ link: await w.link(w.owner, w.onFolder(w.team)), documentId: uuidv7() })],
  ["a named folder link", named, async w => ({ link: await w.link(w.owner, w.onFolder(w.team), { recipients: [w.reader.id] }), documentId: w.inside })],
  ["a Source link", everyone, async w => ({ link: await w.link(w.owner, w.onSource(w.owner.sourceId)), documentId: w.outside })],
  ["a Source link on a document under an archived folder", noOne, async w => ({ link: await w.link(w.owner, w.onSource(w.owner.sourceId)), documentId: w.hidden })],
  ["a Source link on a document of someone else", noOne, async w => ({ link: await w.link(w.owner, w.onSource(w.owner.sourceId)), documentId: w.inLeftSpace })],
  ["a named Source link", named, async w => ({ link: await w.link(w.owner, w.onSource(w.owner.sourceId), { recipients: [w.reader.id] }), documentId: w.outside })],
  ["a link on an archived Source", noOne, async w => ({ link: await w.link(w.closedSource, w.onSource(w.closedSource.sourceId)), documentId: w.inClosedSource })],
  ["a link in an archived Source", noOne, async w => ({ link: await w.link(w.closedSource, w.onDocument(w.inClosedSource)), documentId: w.inClosedSource })],
  ["a link in an archived Workspace", noOne, async w => ({ link: await w.link(w.closedSpace, w.onDocument(w.inClosedSpace)), documentId: w.inClosedSpace })],
  ["a link whose creator lost their membership", noOne, async w => ({ link: await w.link(w.leftSpace, w.onDocument(w.inLeftSpace)), documentId: w.inLeftSpace })],
  ["a link by someone who does not own the document", noOne, async w => ({ link: await w.link(w.stranger, w.onDocument(w.inside)), documentId: w.inside })],
];

describe("a link judged from rows read together", () => {
  let w: World, asked: Case[];
  beforeAll(async () => { w = await world(); asked = await Promise.all(cases.map(([, , make]) => make(w))); }, 60_000);

  const review = new DocumentReviewService(uow(), () => NOW) as unknown as { linkValid(r: KnowledgeRepositories, link: DocumentShareLink, documentId: string, viewerId: string | null): Promise<boolean> };
  const viewers = (): Array<[keyof Opens, string | null]> => [["reader", w.reader.id], ["stranger", w.stranger.id], ["owner", w.owner.id], ["nobody", null]];

  it.each(cases.map(([name, opens], index) => [name, opens, index] as const))("%s opens for the same people", async (_name, opens, index) => {
    for (const [viewer, id] of viewers()) {
      const log = logStatements(pool);
      await new MariaDbUnitOfWork(log.pool).read(async r => {
        const reads = new ListReads(r, id ?? w.reader.id);
        // Every case at once, as a list loads them: one link's rows must not answer for another's.
        await reads.load(asked);
        const loaded = log.statements.length;
        const { link, documentId } = asked[index];
        expect(await review.linkValid(reads.r, link, documentId, id), `${viewer}, from loaded rows`).toBe(opens[viewer]);
        const target = await openNamedTarget(reads.r, link, id ?? "", NOW);
        expect(log.statements.length, `${viewer}: no further statement`).toBe(loaded);
        expect(loaded).toBeLessThanOrEqual(7);
        expect(await review.linkValid(r, link, documentId, id), `${viewer}, from the database`).toBe(opens[viewer]);
        expect(target).toEqual(await openNamedTarget(r, link, id ?? "", NOW));
      });
    }
  });

  it("still reads from the database what nobody loaded", async () => {
    await uow().read(async r => {
      const reads = new ListReads(r, w.reader.id);
      for (const [index, [, opens]] of cases.entries()) expect(await review.linkValid(reads.r, asked[index].link, asked[index].documentId, w.reader.id)).toBe(opens.reader);
    });
  });

  it("reads again only what it has not read", async () => {
    const log = logStatements(pool);
    await new MariaDbUnitOfWork(log.pool).read(async r => {
      const reads = new ListReads(r, w.reader.id);
      await reads.load(asked);
      const first = log.statements.length;
      await reads.load(asked);
      expect(log.statements.length).toBe(first);
    });
  });
});

describe("titles, names and discussions of many entries", () => {
  it("asks once for each document and person, however often they come up", async () => {
    const w = await world();
    const log = logStatements(pool);
    await new MariaDbUnitOfWork(log.pool).read(async r => {
      const reads = new ListReads(r, w.reader.id);
      const gone = uuidv7();
      expect(await reads.titles(w.reader.caller, [w.inside, w.outside, w.inside, gone])).toEqual(new Map([
        [w.inside, { documentId: w.inside, sourceId: w.owner.sourceId, title: "Inside" }], [w.outside, { documentId: w.outside, sourceId: w.owner.sourceId, title: "Outside" }],
      ]));
      expect(await reads.names([w.owner.id, w.reader.id, w.owner.id, gone])).toEqual(new Map([[w.owner.id, "Owner"], [w.reader.id, "Reader"]]));
      expect(log.statements).toHaveLength(2);
      expect((await reads.titles(w.reader.caller, [w.outside, gone])).get(w.outside)?.title).toBe("Outside");
      expect((await reads.names([w.reader.id, gone])).get(w.reader.id)).toBe("Reader");
      expect(log.statements).toHaveLength(2);
    });
  });
});
