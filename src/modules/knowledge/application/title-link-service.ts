import { resolveAuthoredTitle, titleFieldValue } from "@/lib/authored-title";
import { UNTITLED } from "@/lib/untitled";
import { readAsCaller } from "@/modules/identity/application/sync-caller-identity";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { ContentTooLargeError } from "@/shared/domain/errors";
import { carryHeadingAliases } from "@/shared/markdown/heading-aliases";
import { canonicalizeJsonObject } from "../domain/content";
import { isDocumentLocked } from "../domain/document-lock";
import { DocumentArchivedError, DocumentLockedError, DocumentNotFoundError, RevisionConflictError, SourceArchivedError, SourceReadOnlyError, ValidationError } from "../domain/errors";
import type { KnowledgeRevision } from "../domain/revision";
import { isHubManaged } from "../domain/source-policy";
import { opensByTitle, retitleLinks, titleLinksOf } from "../domain/title-links";
import type { LinkIndexState } from "../ports/document-link-repository";
import type { KnowledgeUnitOfWork } from "../ports/unit-of-work";
import type { HubKnowledgeCommandService } from "./hub-knowledge-command-service";
import { requireVisibleDocument } from "./internal/require-visible-document";
import { BACKLINK_LIMIT } from "./knowledge-link-service";

/** Why a page's links cannot be updated: somebody locked it, or its folder sync would write over the change. */
export type TitleLinkBlock = "LOCKED" | "SYNCED";
export type TitleLinkPage = { documentId: string; sourceId: string; sourceName: string; title: string; count: number; blocked: TitleLinkBlock | null };
export type TitleLinksView = {
  workspaceId: string;
  documentId: string;
  /** The page's title now. */
  title: string;
  total: number;
  updatable: number;
  /** By title, at most `BACKLINK_LIMIT`; `total` and `updatable` count the rest too. */
  pages: TitleLinkPage[];
  index: LinkIndexState;
};
/** `CHANGED`: somebody kept saving it. `NOT_WRITTEN`: at least one of its links could not be rewritten. */
export type TitleLinkSkip = { documentId: string; sourceId: string; title: string; reason: TitleLinkBlock | "CHANGED" | "NOT_WRITTEN" };
export type TitleLinksUpdate = {
  updated: { documentId: string; previousRevisionId: string; revisionId: string }[];
  skipped: TitleLinkSkip[];
  /** Pass it as `after` to go on; `null` when every page has had its turn. */
  next: string | null;
};

/** One request writes at most this many pages, or for this long: a transaction and two parses each. */
const PAGES_PER_REQUEST = 20;
const REQUEST_MS = 5_000;

/**
 * A page was renamed, and pages link to it by its old title (`2026-12-27-rename-updates-links-design.md`). `look` says
 * which; `update` writes the new title there, each page in a transaction of its own through the ordinary revision
 * write, so its permission, lock, ownership and conflict checks hold here as in the editor.
 */
export class TitleLinkService {
  constructor(
    private readonly unitOfWork: KnowledgeUnitOfWork,
    private readonly hub: Pick<HubKnowledgeCommandService, "createRevision">,
    private readonly options: { pages?: number; milliseconds?: number } = {},
  ) {}

  async look(caller: CallerContext, documentId: string, from: string): Promise<TitleLinksView> {
    const { workspaceId, title, pages, index } = await this.plan(caller, documentId, from);
    const shown = pages.map(({ page }) => page)
      .sort((left, right) => left.title.localeCompare(right.title) || (left.documentId < right.documentId ? -1 : 1));
    return {
      workspaceId, documentId, title, index,
      total: shown.length,
      updatable: shown.filter((page) => !page.blocked).length,
      pages: shown.slice(0, BACKLINK_LIMIT),
    };
  }

  /** `to` must be the page's title now: a page renamed again meanwhile gets no links to a title it has already lost. */
  async update(caller: CallerContext, documentId: string, input: { from: string; to: string; after?: string }): Promise<TitleLinksUpdate> {
    const started = Date.now();
    const limit = this.options.pages ?? PAGES_PER_REQUEST;
    const milliseconds = this.options.milliseconds ?? REQUEST_MS;
    const { title, byTitle, pages } = await this.plan(caller, documentId, input.from);
    if (title !== input.to) throw new RevisionConflictError("The document was renamed again. Look at its links once more.");
    const target = { documentId, title, byTitle };

    const result: TitleLinksUpdate = { updated: [], skipped: [], next: null };
    let tried = 0;
    let last: string | null = null;
    const turns = pages.filter(({ page }) => input.after === undefined || page.documentId > input.after)
      .sort((left, right) => (left.page.documentId < right.page.documentId ? -1 : 1));
    for (const { page, targets } of turns) {
      if (last !== null && (tried >= limit || (tried > 0 && Date.now() - started >= milliseconds))) {
        result.next = last;
        break;
      }
      if (page.blocked) {
        result.skipped.push(skipped(page, page.blocked));
      } else {
        tried += 1;
        try {
          const { saved, reason } = await this.updatePage(caller, page.documentId, targets, target);
          if (saved) result.updated.push(saved);
          if (reason) result.skipped.push(skipped(page, reason));
        } catch (error) {
          // The pages before this one are written: the caller is told so, and asks again from here for the reason.
          if (last === null || result.updated.length === 0) throw error;
          result.next = last;
          break;
        }
      }
      last = page.documentId;
    }
    return result;
  }

  /** The new version, and why a link was left. Neither when the page no longer has such a link. */
  private async updatePage(
    caller: CallerContext,
    documentId: string,
    targets: ReadonlySet<string>,
    target: { documentId: string; title: string; byTitle: boolean },
  ): Promise<{ saved?: TitleLinksUpdate["updated"][number]; reason?: TitleLinkSkip["reason"] }> {
    // Once more when somebody saved the page in between: their words are in the version read then.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { current, title } = await readAsCaller(this.unitOfWork, caller, async (repositories) => ({
        current: await repositories.revisions.findCurrent(documentId),
        title: (await repositories.revisions.findCurrent(target.documentId))?.title,
      }));
      if (title !== target.title) throw new RevisionConflictError("The document was renamed again. Look at its links once more.");
      if (!current) return {};
      const { markdown, changed, left } = retitleLinks(current.markdown, targets, target);
      const reason = left > 0 ? "NOT_WRITTEN" as const : undefined;
      if (changed === 0) return { reason };
      try {
        const saved = await this.hub.createRevision(caller, {
          documentId,
          expectedCurrentRevisionId: current.id,
          saveMode: "LINKS",
          title: titleAfter(current, markdown),
          markdown,
          metadata: canonicalizeJsonObject(carryHeadingAliases(current.metadata, current.markdown, markdown).metadata),
        });
        return { saved: { documentId, previousRevisionId: current.id, revisionId: saved.revisionId }, reason };
      } catch (error) {
        if (error instanceof RevisionConflictError) continue;
        if (error instanceof DocumentLockedError) return { reason: "LOCKED" };
        if (error instanceof SourceReadOnlyError) return { reason: "SYNCED" };
        // Archived a moment ago: its links are nobody's to follow now.
        if (error instanceof DocumentArchivedError || error instanceof SourceArchivedError || error instanceof DocumentNotFoundError) return {};
        if (error instanceof ContentTooLargeError || error instanceof ValidationError) return { reason: "NOT_WRITTEN" };
        throw error;
      }
    }
    return { reason: "CHANGED" };
  }

  private async plan(caller: CallerContext, documentId: string, from: string) {
    return readAsCaller(this.unitOfWork, caller, async (repositories) => {
      const { document, policy } = await requireVisibleDocument(repositories, caller, documentId, false);
      const workspaceId = policy.workspaceId;
      const catalog = await repositories.links.loadCatalog(workspaceId);
      const entries = new Map(catalog.map((entry) => [entry.documentId, entry]));
      const found = titleLinksOf(catalog, await repositories.links.loadValidEdges(workspaceId), document.id, from);
      const sources = new Map((await repositories.sourcePolicy.listByWorkspaceId(workspaceId)).map((source) => [source.id, source]));
      const locked = new Set((await repositories.documents.findByIds([...found.keys()])).filter(isDocumentLocked).map((linking) => linking.id));
      return {
        workspaceId,
        title: entries.get(document.id)?.title ?? UNTITLED,
        byTitle: opensByTitle(catalog, document.id),
        index: await repositories.links.countIndexState(workspaceId),
        pages: [...found].map(([id, { targets, count }]) => {
          const { sourceId, title } = entries.get(id)!;
          const source = sources.get(sourceId);
          const blocked: TitleLinkBlock | null = source && !isHubManaged(source) ? "SYNCED" : locked.has(id) ? "LOCKED" : null;
          return { page: { documentId: id, sourceId, sourceName: source?.name ?? "", title, count, blocked }, targets };
        }),
      };
    });
  }
}

function skipped(page: { documentId: string; sourceId: string; title: string }, reason: TitleLinkSkip["reason"]): TitleLinkSkip {
  return { documentId: page.documentId, sourceId: page.sourceId, title: page.title, reason };
}

/**
 * A page named by its own H1 takes the title that H1 has now; a title somebody typed, or the metadata's, stays. So does
 * any title when the H1 says what it said: read again from the text alone, `# [Guide][1]` would not be "Guide".
 */
function titleAfter({ title, markdown, metadata }: Pick<KnowledgeRevision, "title" | "markdown" | "metadata">, next: string): string {
  const typedTitle = titleFieldValue({ title, markdown, metadataTitle: metadata.title });
  const named = (text: string) => resolveAuthoredTitle({ metadataTitle: metadata.title, markdown: text, typedTitle }).title;
  return named(next) === named(markdown) ? title : named(next) || UNTITLED;
}
