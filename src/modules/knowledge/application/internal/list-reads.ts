import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { Workspace } from "@/modules/workspaces/domain/workspace";
import type { WorkspaceMembership } from "@/modules/workspaces/domain/workspace-membership";
import { isUuid } from "@/shared/ids/uuidv7";
import type { KnowledgeDocument } from "../../domain/document";
import { commentsByThread, type ReviewComment, type ReviewThread } from "../../domain/document-review";
import type { DocumentShareLink, TreeChainNode } from "../../domain/document-share-link";
import type { SourcePolicy } from "../../domain/source-policy";
import type { KnowledgeTreeNode } from "../../domain/tree-node";
import type { CurrentTitle } from "../../ports/revision-repository";
import type { DocumentLocation } from "../../ports/tree-repository";
import type { KnowledgeRepositories } from "../../ports/unit-of-work";

/** A link about to be judged. A folder's or a Source's names the document it is asked about, unless only the link itself is judged. */
export type LinkQuestion = { link: DocumentShareLink; documentId?: string };

/** Values read together, by lower-case key. */
class Held<Value> {
  private readonly values = new Map<string, Value | null>();
  /** Reads those of `keys` it does not hold. One that is not there is held as null, so it is not looked for again. */
  async load(keys: readonly string[], read: (missing: string[]) => Promise<Array<readonly [string, Value]>>): Promise<void> {
    const missing = [...new Set(keys.map(key => key.toLowerCase()))].filter(key => !this.values.has(key));
    if (missing.length === 0) return;
    const found = new Map(await read(missing));
    for (const key of missing) this.hold(key, found.get(key) ?? null);
  }
  /** One value; `read` answers for it when nobody loaded it, and is held too. */
  async find(key: string, read: () => Promise<Value | null>): Promise<Value | null> {
    const held = this.get(key);
    return held === undefined ? this.hold(key, await read()) : held;
  }
  hold(key: string, value: Value | null): Value | null {
    this.values.set(key.toLowerCase(), value);
    return value;
  }
  /** Null when it is not there; undefined when nobody read it. */
  get(key: string): Value | null | undefined { return this.values.get(key.toLowerCase()); }
  /** Those of `keys` that are there. */
  among(keys: readonly string[]): ReadonlyMap<string, Value> {
    return new Map(keys.flatMap(key => { const value = this.get(key); return value == null ? [] : [[key, value] as const]; }));
  }
}

const byId = <Row extends { id: string }>(repository: { findByIds(ids: readonly string[]): Promise<Row[]> }) =>
  async (ids: string[]) => (await repository.findByIds(ids)).map(row => [row.id, row] as const);
/** `base`, with these methods answered here instead. */
const answering = <Repository extends object>(base: Repository, methods: Partial<Repository>): Repository => Object.assign(Object.create(base) as Repository, methods);
const present = <Value>(value: Value | null | undefined): value is Value => value != null;
const membershipKey = (workspaceId: string, userId: string) => `${workspaceId}:${userId}`;
const chainKey = ({ documentId, sourceId }: DocumentLocation) => `${documentId}:${sourceId}`;

/**
 * The rows one reader's list is judged and shown from, each kind read in one statement for all its entries (list read
 * batching design). Made inside one unit of work and dropped with it: nothing here outlives the request, and a write
 * never reads through it. It decides nothing. `r` is what the judgements read through: the same repositories, whose
 * single-row reads answer from what `load` read. A row nobody loaded is read from the database when it is asked for, so
 * a missing `load` costs a statement, never an answer.
 */
export class ListReads {
  readonly r: KnowledgeRepositories;
  private readonly naming = new Held<true>();
  private readonly documents = new Held<KnowledgeDocument>();
  private readonly folders = new Held<KnowledgeTreeNode>();
  private readonly sources = new Held<SourcePolicy>();
  private readonly workspaces = new Held<Workspace>();
  private readonly memberships = new Held<WorkspaceMembership>();
  private readonly chains = new Held<TreeChainNode[]>();
  private readonly threadRows = new Held<ReviewThread>();
  private readonly linkRows = new Held<DocumentShareLink>();
  private readonly commentRows = new Held<ReviewComment[]>();
  private readonly commentThreads = new Held<string>();
  private readonly titleRows = new Held<CurrentTitle>();
  private readonly nameRows = new Held<string>();
  private personal: Promise<Workspace | null> | undefined;

  constructor(private readonly base: KnowledgeRepositories, private readonly readerId: string) {
    const { documents, tree, sourcePolicy, workspaces, workspaceMemberships, shareLinks } = base;
    this.r = {
      ...base,
      documents: answering(documents, { findById: id => this.documents.find(id, () => documents.findById(id)) }),
      sourcePolicy: answering(sourcePolicy, { findById: id => this.sources.find(id, () => sourcePolicy.findById(id)) }),
      workspaces: answering(workspaces, { findById: id => this.workspaces.find(id, () => workspaces.findById(id)) }),
      workspaceMemberships: answering(workspaceMemberships, {
        find: (workspaceId, userId) => this.memberships.find(membershipKey(workspaceId, userId), () => workspaceMemberships.find(workspaceId, userId)),
      }),
      shareLinks: answering(shareLinks, {
        // Only the reader's own are held: whether a link names anyone else is another question.
        isRecipient: async (linkId, userId) => userId.toLowerCase() !== readerId.toLowerCase() ? shareLinks.isRecipient(linkId, userId)
          : await this.naming.find(linkId, async () => await shareLinks.isRecipient(linkId, userId) || null) !== null,
      }),
      tree: answering(tree, {
        findById: id => this.folders.find(id, () => tree.findById(id)),
        listDocumentChains: async asked => {
          await this.loadChains(asked);
          return new Map(asked.flatMap(document => { const chain = this.chains.get(chainKey(document)); return chain ? [[document.documentId, chain] as const] : []; }));
        },
      }),
    };
  }

  /** Reads what judging these links for the reader takes. At most seven statements, whatever their number. */
  async load(questions: readonly LinkQuestion[]): Promise<void> {
    const { base, readerId } = this;
    const links = questions.map(question => question.link);
    // As `audienceAdmits`: a link's owner is never looked up, and a malformed id would make the UUID column raise.
    if (isUuid(readerId)) {
      const listed = links.filter(link => link.audience === "NAMED" && link.createdBy.toLowerCase() !== readerId.toLowerCase());
      await this.naming.load(listed.map(link => link.id), async ids => (await base.shareLinks.listNaming(readerId, ids)).map(id => [id, true] as const));
    }
    await this.documents.load(questions.flatMap(({ link, documentId }) => [link.target.kind === "DOCUMENT" ? link.target.documentId : null, documentId]).filter(present), byId(base.documents));
    await this.folders.load(links.map(link => link.target.kind === "FOLDER" ? link.target.folderNodeId : null).filter(present), byId(base.tree));
    const sourceOf = (documentId: string | undefined) => documentId === undefined ? null : this.documents.get(documentId)?.sourceId;
    const opened = ({ target }: DocumentShareLink) => target.kind === "SOURCE" ? target.sourceId
      : target.kind === "FOLDER" ? this.folders.get(target.folderNodeId)?.sourceId : sourceOf(target.documentId);
    const sourceIds = questions.flatMap(({ link, documentId }) => [opened(link), sourceOf(documentId)]).filter(present);
    await this.sources.load(sourceIds, byId(base.sourcePolicy));
    await this.workspaces.load(sourceIds.map(id => this.sources.get(id)?.workspaceId).filter(present), byId(base.workspaces));
    const memberships = links.map(link => {
      const workspaceId = this.sources.get(opened(link) ?? "")?.workspaceId;
      return workspaceId === undefined ? null : membershipKey(workspaceId, link.createdBy);
    }).filter(present);
    await this.memberships.load(memberships, async keys => (await base.workspaceMemberships.findMany(keys.map(key => {
      const [workspaceId, userId] = key.split(":");
      return { workspaceId, userId };
    }))).map(row => [membershipKey(row.workspaceId, row.userId), row] as const));
    // A document's own link opens it wherever it is filed; the other two reach it only along its folders.
    const filed = questions.map(({ link, documentId }) => link.target.kind !== "DOCUMENT" && documentId !== undefined ? this.documents.get(documentId) : null);
    await this.loadChains(filed.filter(present).map(document => ({ documentId: document.id, sourceId: document.sourceId })));
  }

  private async loadChains(documents: readonly DocumentLocation[]): Promise<void> {
    await this.chains.load(documents.map(chainKey), async keys => {
      const missing = keys.map(key => { const [documentId, sourceId] = key.split(":"); return { documentId, sourceId }; });
      const found = await this.base.tree.listDocumentChains(missing);
      return missing.flatMap(document => { const chain = found.get(document.documentId); return chain ? [[chainKey(document), chain] as const] : []; });
    });
  }

  async threads(ids: readonly string[]): Promise<ReadonlyMap<string, ReviewThread>> {
    await this.threadRows.load(ids, byId(this.base.reviewThreads));
    return this.threadRows.among(ids);
  }

  async links(ids: readonly string[]): Promise<ReadonlyMap<string, DocumentShareLink>> {
    await this.linkRows.load(ids, byId(this.base.shareLinks));
    return this.linkRows.among(ids);
  }

  /** Every comment of these discussions, each discussion's oldest first. */
  async comments(threadIds: readonly string[]): Promise<ReadonlyMap<string, ReviewComment[]>> {
    await this.commentRows.load(threadIds, async ids => {
      const comments = await this.base.reviewComments.listByThreads(ids);
      for (const comment of comments) this.commentThreads.hold(comment.id, comment.threadId);
      return [...commentsByThread(comments)];
    });
    return this.commentRows.among(threadIds);
  }

  /** The discussion each of these comments is in. */
  async threadsOf(commentIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    await this.commentThreads.load(commentIds, async ids => (await this.base.reviewComments.findByIds(ids)).map(comment => [comment.id, comment.threadId] as const));
    return this.commentThreads.among(commentIds);
  }

  /**
   * What each document is called now and the Source it is in, never its body. `caller` is unused, but a title is content,
   * and every knowledge entry that reads content must require a caller (`tests/unit/share-link-single-exception.test.ts`).
   */
  async titles(caller: CallerContext, documentIds: readonly string[]): Promise<ReadonlyMap<string, CurrentTitle>> {
    await this.titleRows.load(documentIds, async ids => (await this.base.revisions.listCurrentTitles(ids)).map(row => [row.documentId, row] as const));
    return this.titleRows.among(documentIds);
  }

  async names(userIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    await this.nameRows.load(userIds, async ids => (await this.base.users.findByIds(ids)).map(user => [user.id, user.name] as const));
    return this.nameRows.among(userIds);
  }

  /** The reader's own My Space, read once, and only for a list that has an address to give in it. */
  personalWorkspace(): Promise<Workspace | null> {
    return this.personal ??= this.base.workspaces.findPersonalByOwnerUserId(this.readerId);
  }
}
