import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { SavedShareService } from "@/modules/knowledge/application/saved-share-service";
import type { ReviewAnchor } from "@/modules/knowledge/domain/document-review";
import { projectReviewBlocks } from "@/modules/knowledge/domain/review-anchor";
import type { KnowledgeUnitOfWork } from "@/modules/knowledge/ports/unit-of-work";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { logStatements } from "../fixtures/statement-log";

/**
 * List read batching design: a list costs the same number of statements however many entries it holds, and none of them
 * opens a transaction. Every entry here has its own owner, Workspace, document, author and link, so a read per entry shows.
 */
let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const MARKDOWN = "A secret passage here.";
const block = projectReviewBlocks(MARKDOWN)[0];
const ANCHOR: ReviewAnchor = { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 2, endUtf16: 16, exact: "secret passage", prefix: "A ", suffix: " here." };

const uow = () => new MariaDbUnitOfWork(pool);
const hub = () => new HubKnowledgeCommandServiceImpl(uow());
const shares = (unitOfWork: KnowledgeUnitOfWork = uow()) => new DocumentShareService(unitOfWork, new RandomShareTokenIssuer());
const review = (unitOfWork: KnowledgeUnitOfWork = uow()) => new DocumentReviewService(unitOfWork, () => new Date(), () => true);

async function person(name: string) {
  const id = uuidv7();
  const identity = { id, emp_id: `LIST-${id}`, name, org_code: "LIST" };
  await uow().run(r => r.users.upsertIdentity(identity));
  const caller = callerFromIdentity(identity);
  const { workspace } = await new PersonalWorkspaceService(uow()).ensurePersonalWorkspace(id);
  return { id, name, caller, workspaceId: workspace.id, sourceId: await ensureDefaultHubSource(uow(), caller, workspace.id) };
}
type Person = Awaited<ReturnType<typeof person>>;
type Written = { documentId: string; revisionId: string };
type Link = { id: string; path: string };

const write = (owner: Person, title: string, parentId: string | null = null): Promise<Written> =>
  hub().createDocument(owner.caller, { sourceId: owner.sourceId, parentId, title, markdown: MARKDOWN, metadata: {} });
/** `through` a folder or Source link the page names the document it is reading; through the document's own link it does not. */
const discuss = (writer: Person, link: Link, document: Written, body: string, { mentions = [] as string[], through = false } = {}) =>
  review().createForLink(writer.caller, { token: link.path.slice(3), ...(through ? { documentId: document.documentId } : {}), expectedRevisionId: document.revisionId, anchor: ANCHOR, body, idempotencyKey: randomUUID(), mentions });
const reply = (writer: Person, link: Link, document: Written, threadId: string, body: string, through = false) =>
  review().replyForLink(writer.caller, { token: link.path.slice(3), ...(through ? { documentId: document.documentId } : {}), threadId, body, idempotencyKey: randomUUID() });

/** Everything one reader's lists can hold, `size` of each kind. */
async function readerWith(size: number) {
  const me = await person("Reader");
  for (let index = 0; index < size; index += 1) {
    const owner = await person(`Owner ${index}`), colleague = await person(`Colleague ${index}`), outsider = await person(`Outsider ${index}`);
    const { treeNodeId: folderNodeId } = await hub().createFolder(owner.caller, { sourceId: owner.sourceId, parentId: null, name: `Team ${index}` });
    // Discussions I follow, through each kind of link, each with one reply I have not seen.
    const plain = await write(owner, `Plain ${index}`), filed = await write(owner, `Filed ${index}`, folderNodeId), placed = await write(owner, `Placed ${index}`);
    const plainLink = await shares().create(owner.caller, { documentId: plain.documentId });
    const folderLink = await shares().createForFolder(owner.caller, { folderNodeId });
    const sourceLink = await shares().createForSource(owner.caller, { sourceId: owner.sourceId });
    for (const [link, document, through] of [[plainLink, plain, false], [folderLink, filed, true], [sourceLink, placed, true]] as const) {
      const thread = await discuss(me, link, document, "What does this mean?", { through });
      await reply(colleague, link, document, thread.id, "It means this.", through);
    }
    // Shares that name me, each kind; a colleague mentions me through the first.
    const named = await write(owner, `Named ${index}`);
    const namedLink = await shares().create(owner.caller, { documentId: named.documentId, recipients: [me.id, colleague.id] });
    await shares().createForFolder(owner.caller, { folderNodeId, recipients: [me.id] });
    await shares().createForSource(owner.caller, { sourceId: owner.sourceId, recipients: [me.id] });
    await discuss(colleague, namedLink, named, "Please look at this.", { mentions: [me.id] });
    // A proposal as each of its parties. As proposer: I name an outsider, and the owner declines.
    await discuss(me, namedLink, named, "They should see this.", { mentions: [outsider.id] });
    const [mine] = await shares().listProposals(owner.caller, namedLink.id);
    await shares().declineProposal(owner.caller, namedLink.id, mine.id);
    // As the proposed person: a colleague names me through a link that does not.
    const closed = await write(owner, `Closed ${index}`);
    const closedLink = await shares().create(owner.caller, { documentId: closed.documentId, recipients: [colleague.id] });
    await discuss(colleague, closedLink, closed, "Ask them too.", { mentions: [me.id] });
    // As the owner, who also gets the comment itself.
    const own = await write(me, `Mine ${index}`);
    const ownLink = await shares().create(me.caller, { documentId: own.documentId, recipients: [colleague.id] });
    await discuss(colleague, ownLink, own, "May they see it?", { mentions: [outsider.id] });
  }
  return me;
}

/** The statements one read makes, and how many entries it answered with. */
async function measured(read: (unitOfWork: KnowledgeUnitOfWork) => Promise<number>) {
  const log = logStatements(pool);
  const entries = await read(new MariaDbUnitOfWork(log.pool));
  return { entries, statements: log.statements };
}

/** What is not a SELECT, BEGIN among it. `uow.read` commits each statement by itself, so nothing that runs in it may write. */
const notReads = (statements: string[]) => statements.filter(statement => !/^(SET STATEMENT \S+ FOR )?\(?(SELECT|WITH)\b/i.test(statement));

describe("a reader's lists", () => {
  const FEW = 2, MANY = 5;
  let few: Person, many: Person;
  beforeAll(async () => { few = await readerWith(FEW); many = await readerWith(MANY); }, 60_000);

  // Per kind of entry: 3 replies in followed discussions, 1 live mention, 3 named shares, 3 proposals, 1 notice of my own document.
  const lists: Array<[string, number, (me: Person, unitOfWork: KnowledgeUnitOfWork) => Promise<number>]> = [
    ["the badge", 11, async (me, u) => (await review(u).countUnreadForOwner(me.caller)).count],
    ["the unread list", 11, async (me, u) => (await review(u).listUnreadForOwner(me.caller)).notifications.length],
    // Only the notice of my own document: the others are of discussions on somebody else's.
    ["the badges of my documents", 1, async (me, u) => (await review(u).listUnreadThreadsForOwner(me.caller)).threads.length],
    // The rows of the three follows, my own document and the discussion I am named in; the named shares; the proposals.
    ["the Inbox", 12, async (me, u) => {
      const page = await review(u).listInbox(me.caller, { kind: "all", status: "all", unread: false });
      return page.discussions.length + page.shared.length + (page.proposals?.length ?? 0);
    }],
    // The three follows, the discussion I am named in and the one I started beside it.
    ["Shares, Discussions", 5, async (me, u) => (await review(u).listFollowedDiscussions(me.caller)).items.length],
    ["Shares, Shared with me", 3, async (me, u) => (await new SavedShareService(u).listNamedForRecipient(me.caller, me.workspaceId)).length],
  ];

  it.each(lists)("%s takes as many statements for five of each entry as for two", async (_name, each, read) => {
    const small = await measured(u => read(few, u)), large = await measured(u => read(many, u));
    expect([small.entries, large.entries]).toEqual([each * FEW, each * MANY]);
    expect(large.statements).toHaveLength(small.statements.length);
    expect(notReads(small.statements)).toEqual([]);
  });
});

describe("the discussion of one document", () => {
  /** `threads` discussions on one document, each started and answered by its own people, who name one another. */
  async function discussed(threads: number) {
    const owner = await person("Document owner");
    const document = await write(owner, "Discussed");
    const link = await shares().create(owner.caller, { documentId: document.documentId });
    for (let index = 0; index < threads; index += 1) {
      const [asker, answerer] = [await person(`Asker ${index}`), await person(`Answerer ${index}`)];
      const thread = await discuss(asker, link, document, `@${answerer.name} is this right?`, { mentions: [answerer.id] });
      await reply(answerer, link, document, thread.id, "It is.");
    }
    return { owner, document, token: link.path.slice(3) };
  }
  type Discussed = Awaited<ReturnType<typeof discussed>>;
  const FEW = 2, MANY = 5;
  let few: Discussed, many: Discussed;
  beforeAll(async () => { few = await discussed(FEW); many = await discussed(MANY); }, 60_000);

  const reads: Array<[string, (d: Discussed, unitOfWork: KnowledgeUnitOfWork) => Promise<number>]> = [
    ["its owner", async (d, u) => (await review(u).queryForOwner(d.owner.caller, d.document.documentId)).threads.flatMap(t => t.comments).filter(c => c.authorName).length],
    ["a reader of its link", async (d, u) => (await review(u).queryForLink(null, d.token)).threads.flatMap(t => t.comments).filter(c => c.authorName).length],
  ];

  it.each(reads)("takes as many statements for five discussions as for two, for %s", async (_name, read) => {
    const small = await measured(u => read(few, u)), large = await measured(u => read(many, u));
    expect([small.entries, large.entries]).toEqual([2 * FEW, 2 * MANY]);
    expect(large.statements).toHaveLength(small.statements.length);
    expect(notReads(small.statements)).toEqual([]);
  });
});

describe("the links an owner may hand over", () => {
  /** A document `depth` folders down, each folder with a link of its own. */
  async function filedUnder(depth: number) {
    const owner = await person("Filing owner");
    let parentId: string | null = null;
    for (let index = 0; index < depth; index += 1) {
      const folder: { treeNodeId: string } = await hub().createFolder(owner.caller, { sourceId: owner.sourceId, parentId, name: `Level ${index}` });
      parentId = folder.treeNodeId;
      await shares().createForFolder(owner.caller, { folderNodeId: parentId });
    }
    return { owner, document: await write(owner, "Deep", parentId) };
  }

  it("takes as many statements five folders down as two", async () => {
    const read = (f: Awaited<ReturnType<typeof filedUnder>>) => measured(async u => (await review(u).mentionLinksForOwner(f.owner.caller, { documentId: f.document.documentId })).links.length);
    const small = await read(await filedUnder(2)), large = await read(await filedUnder(5));
    expect([small.entries, large.entries]).toEqual([2, 5]);
    expect(large.statements).toHaveLength(small.statements.length);
    expect(notReads(small.statements)).toEqual([]);
  });
});

describe("where a reader's favourites and drafts are", () => {
  it("takes as many statements for five documents as for two, and answers by the id it was asked for", async () => {
    const me = await person("Collector"), stranger = await person("Stranger");
    const mine = [];
    for (let index = 0; index < 5; index += 1) mine.push((await write(me, `Kept ${index}`)).documentId);
    await hub().archiveDocument(me.caller, mine[1]);
    const theirs = (await write(stranger, "Not mine")).documentId;
    const locate = (ids: string[], includeArchived = true) => {
      let found = new Map<string, { sourceId: string; workspaceId: string }>();
      return measured(async u => { found = await new KnowledgeQueryServiceImpl(u).locateDocuments({ ...me.caller, identitySynced: true }, ids, { includeArchived }); return found.size; }).then(read => ({ ...read, found }));
    };
    const small = await locate([mine[0], mine[1], theirs]), large = await locate([...mine, theirs, uuidv7()]);
    expect([small.entries, large.entries]).toEqual([2, 5]);
    expect(large.statements).toHaveLength(small.statements.length);
    // The documents, their Sources, and the caller's access to the two Workspaces they are in.
    expect(small.statements).toHaveLength(4);
    const here = { sourceId: me.sourceId, workspaceId: me.workspaceId };
    const asked = [mine[2].toUpperCase(), mine[1], mine[0]];
    expect([...(await locate(asked)).found]).toEqual(asked.map(id => [id, here]));
    expect([...(await locate(asked, false)).found.keys()]).toEqual([asked[0], asked[2]]);
  });
});

describe("what an owner has shared", () => {
  /** A document in a folder, with `links` named shares on the document, its folder and its Source, each naming two people. */
  async function shared(links: number) {
    const owner = await person("Sharing owner"), people = [(await person("First")).id, (await person("Second")).id];
    const { treeNodeId: folderNodeId } = await hub().createFolder(owner.caller, { sourceId: owner.sourceId, parentId: null, name: "Shared" });
    const document = await write(owner, "Shared page", folderNodeId);
    for (let index = 0; index < links; index += 1) {
      await shares().create(owner.caller, { documentId: document.documentId, recipients: people });
      await shares().createForFolder(owner.caller, { folderNodeId, recipients: people });
      await shares().createForSource(owner.caller, { sourceId: owner.sourceId, recipients: people });
    }
    await shares().create(owner.caller, { documentId: document.documentId });
    return { caller: { ...owner.caller, identitySynced: true as const }, workspaceId: owner.workspaceId, sourceId: owner.sourceId, folderNodeId, documentId: document.documentId };
  }
  type Shared = Awaited<ReturnType<typeof shared>>;
  const FEW = 2, MANY = 5;
  let few: Shared, many: Shared;
  beforeAll(async () => { few = await shared(FEW); many = await shared(MANY); }, 60_000);

  const named = (views: Array<{ recipientCount: number | null }>) => views.filter(view => view.recipientCount === 2).length;
  const reads: Array<[string, (s: Shared, unitOfWork: KnowledgeUnitOfWork) => Promise<number>]> = [
    ["a document's links", async (s, u) => named(await shares(u).list(s.caller, s.documentId))],
    ["a folder's links", async (s, u) => named(await shares(u).listForFolder(s.caller, s.folderNodeId))],
    ["a Source's links", async (s, u) => named(await shares(u).listForSource(s.caller, s.sourceId))],
  ];
  it.each(reads)("takes as many statements for five links as for two: %s", async (_name, read) => {
    const small = await measured(u => read(few, u)), large = await measured(u => read(many, u));
    expect([small.entries, large.entries]).toEqual([FEW, MANY]);
    expect(large.statements).toHaveLength(small.statements.length);
  });

  it("is read without a transaction, by statements that only read", async () => {
    const [recipientsOf] = (await shares().list(few.caller, few.documentId)).filter(view => view.audience === "NAMED");
    const others: string[] = [];
    const pure: Record<string, (service: DocumentShareService) => Promise<unknown>> = {
      list: service => service.list(few.caller, few.documentId),
      listForFolder: service => service.listForFolder(few.caller, few.folderNodeId),
      listForSource: service => service.listForSource(few.caller, few.sourceId),
      listRecipients: service => service.listRecipients(few.caller, recipientsOf.id),
      listProposals: service => service.listProposals(few.caller, recipientsOf.id),
      searchRecipientCandidates: service => service.searchRecipientCandidates(few.caller, "First"),
      listManagement: service => service.listManagement(few.caller, few.workspaceId, {}),
      listOpenShareTargets: service => service.listOpenShareTargets(few.caller, few.workspaceId),
      containersSharingDocument: service => service.containersSharingDocument(few.caller, few.documentId),
    };
    for (const [name, read] of Object.entries(pure)) {
      const { statements } = await measured(async u => { await read(shares(u)); return 0; });
      expect(statements.length, name).toBeGreaterThan(0);
      others.push(...notReads(statements).map(statement => `${name}: ${statement}`));
    }
    expect(others).toEqual([]);
  });

  // Note images design: the link, what it covers and what the page shows are one committed view. That takes a transaction.
  it.each<[string, (service: DocumentShareService, token: string) => Promise<unknown>]>([
    ["the page", (service, token) => service.readShared(token, { recordView: false })],
    ["the document it leads to", (service, token) => service.readSharedTarget(token)],
  ])("opens to its reader in one snapshot that cannot write: %s", async (_name, open) => {
    const [link] = (await shares().list(few.caller, few.documentId)).filter(view => view.audience === "LINK");
    const { statements } = await measured(async u => { await open(shares(u), link.path.slice(3)); return 0; });
    expect(notReads(statements)).toEqual(["SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY", "BEGIN", "COMMIT"]);
  });
});
