import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import type { CreateRevisionInput } from "@/modules/knowledge/application/internal/create-revision";
import { KnowledgeLinkServiceImpl } from "@/modules/knowledge/application/knowledge-link-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { TitleLinkService } from "@/modules/knowledge/application/title-link-service";
import { DocumentNotFoundError, RevisionConflictError } from "@/modules/knowledge/domain/errors";
import { WorkspaceAccessDeniedError } from "@/modules/workspaces/domain/errors";
import { resetLinkOwner, linkCaller as owner, hubDocument, linkOutsider, managedDocument, provisionLinkDatabase, reviseHubDocument, setupLinkScope, type LinkScope } from "../fixtures/link-graph";

/** Updating the links a rename broke (docs/superpowers/specs/2026-12-27-rename-updates-links-design.md, part 3). */
let pool: Pool;
let dispose: () => Promise<void>;
let hub: HubKnowledgeCommandServiceImpl;
let queries: KnowledgeQueryServiceImpl;
let links: KnowledgeLinkServiceImpl;
let service: TitleLinkService;

beforeEach(resetLinkOwner);
beforeAll(async () => {
  ({ pool, dispose } = await provisionLinkDatabase());
  const unitOfWork = new MariaDbUnitOfWork(pool);
  hub = new HubKnowledgeCommandServiceImpl(unitOfWork);
  queries = new KnowledgeQueryServiceImpl(unitOfWork);
  links = new KnowledgeLinkServiceImpl(unitOfWork);
  service = new TitleLinkService(unitOfWork, hub);
});
afterAll(async () => { await dispose(); });

const current = (documentId: string) => queries.getCurrentRevision(owner, documentId, { includeArchived: true });
const backlinks = async (documentId: string) => (await links.getDocumentLinks(owner, documentId)).backlinks.map((page) => page.title);

/** A page renamed from "Old plan" to `title`, and pages linking to it by the old one. */
async function renamed(title = "New plan", linking: Record<string, string> = { Linker: "See [[Old plan]]." }, markdown = "the plan") {
  const scope = await setupLinkScope(pool);
  const target = await hubDocument(pool, scope, "Old plan", markdown);
  const pages: Record<string, string> = {};
  for (const [name, body] of Object.entries(linking)) pages[name] = (await hubDocument(pool, scope, name, body)).documentId;
  await reviseHubDocument(pool, target.documentId, target.revisionId, title, markdown);
  return { scope, documentId: target.documentId, pages };
}
const all = { from: "Old plan", to: "New plan" };

describe("looking for the links a rename broke", () => {
  it("lists the pages by title with their links, and says which cannot be updated", async () => {
    const scope: LinkScope = await setupLinkScope(pool);
    const target = await hubDocument(pool, scope, "Old plan", "I am [[Old plan#Top]].");
    const two = await hubDocument(pool, scope, "Two links", "[[Old plan]] and [[old plan|again]]");
    const locked = await hubDocument(pool, scope, "Locked page", "[[Old plan]]");
    const synced = await managedDocument(pool, scope, "notes/synced.md", "Synced page", "[[Old plan]]");
    const archived = await hubDocument(pool, scope, "Archived page", "[[Old plan]]");
    await hubDocument(pool, scope, "Unrelated", "[[Two links]]");
    await hub.setDocumentLock(owner, locked.documentId, true);
    await hub.archiveDocument(owner, archived.documentId);
    await reviseHubDocument(pool, target.documentId, target.revisionId, "New plan", "I am [[Old plan#Top]].");

    expect(await service.look(owner, target.documentId, "Old plan")).toEqual({
      workspaceId: scope.workspaceId, documentId: target.documentId, title: "New plan", total: 4, updatable: 2,
      pages: [
        { documentId: locked.documentId, sourceId: scope.hubSourceId, sourceName: "Hub Notes", title: "Locked page", count: 1, blocked: "LOCKED" },
        { documentId: target.documentId, sourceId: scope.hubSourceId, sourceName: "Hub Notes", title: "New plan", count: 1, blocked: null },
        { documentId: synced.documentId, sourceId: scope.managedSourceId, sourceName: "Vault", title: "Synced page", count: 1, blocked: "SYNCED" },
        { documentId: two.documentId, sourceId: scope.hubSourceId, sourceName: "Hub Notes", title: "Two links", count: 2, blocked: null },
      ],
      index: { documents: 5, stale: 0 },
    });
  });

  it("finds nothing for a title the page never had, and tells a stranger nothing", async () => {
    const { documentId } = await renamed();
    expect(await service.look(owner, documentId, "Some other title")).toMatchObject({ total: 0, updatable: 0, pages: [] });
    await expect(service.look(callerFromIdentity(linkOutsider), documentId, "Old plan")).rejects.toBeInstanceOf(WorkspaceAccessDeniedError);
    await expect(service.update(callerFromIdentity(linkOutsider), documentId, all)).rejects.toBeInstanceOf(WorkspaceAccessDeniedError);
    await expect(service.look(owner, linkOutsider.id, "Old plan")).rejects.toBeInstanceOf(DocumentNotFoundError);
  });
});

describe("updating them", () => {
  it("writes each page once, as a named version of its own, and the links open the page again", async () => {
    const { documentId, pages } = await renamed("New plan", { Linker: "See [[Old plan]] and [[Old plan#Top|here]].", Second: "[[Old plan]]" });
    const before = await current(pages.Linker);
    // What was being written there is kept as a version when the update follows it.
    const typed = await hub.createRevision(owner, { documentId: pages.Linker, expectedCurrentRevisionId: before.id, saveMode: "AUTOSAVE", title: "Linker", markdown: "Typed. See [[Old plan]] and [[Old plan#Top|here]].", metadata: { owner: "hr" } });

    const result = await service.update(owner, documentId, all);

    expect(result.skipped).toEqual([]);
    expect(result.next).toBeNull();
    expect(result.updated.map((page) => page.documentId).sort()).toEqual([pages.Linker, pages.Second].sort());
    const after = await current(pages.Linker);
    expect(result.updated.find((page) => page.documentId === pages.Linker)).toEqual({ documentId: pages.Linker, previousRevisionId: typed.revisionId, revisionId: after.id });
    expect(after).toMatchObject({ title: "Linker", markdown: "Typed. See [[New plan]] and [[New plan#Top|here]].", metadata: { owner: "hr" }, createdBy: owner.identity.id });
    expect(after.history).toMatchObject({ state: "CHECKPOINT", reason: "LINKS", name: "Links updated" });
    const history = await queries.listRevisions(owner, pages.Linker);
    expect(history.find((revision) => revision.id === typed.revisionId)?.history?.state).toBe("CHECKPOINT");
    expect(await backlinks(documentId)).toEqual(["Linker", "Second"]);
    expect(await service.look(owner, documentId, "Old plan")).toMatchObject({ total: 0 });
    // Nothing is left, so pressing again writes nothing.
    expect(await service.update(owner, documentId, all)).toEqual({ updated: [], skipped: [], next: null });
  });

  it("leaves locked and synced pages as they are, and says so", async () => {
    const { scope, documentId, pages } = await renamed("New plan", { Free: "[[Old plan]]", Locked: "[[Old plan]]" });
    const synced = await managedDocument(pool, scope, "synced.md", "Synced", "[[Old plan]]");
    await hub.setDocumentLock(owner, pages.Locked, true);
    const untouched = [await current(pages.Locked), await current(synced.documentId)].map((revision) => revision.id);

    const result = await service.update(owner, documentId, all);

    expect(result.updated.map((page) => page.documentId)).toEqual([pages.Free]);
    expect(result.skipped.map(({ title, reason }) => [title, reason]).sort()).toEqual([["Locked", "LOCKED"], ["Synced", "SYNCED"]]);
    expect([await current(pages.Locked), await current(synced.documentId)].map((revision) => revision.id)).toEqual(untouched);
  });

  it("updates the page's own links with the rest", async () => {
    const { documentId } = await renamed("New plan", {}, "Back to [[Old plan#Top]].");
    expect((await service.update(owner, documentId, all)).updated.map((page) => page.documentId)).toEqual([documentId]);
    expect(await current(documentId)).toMatchObject({ title: "New plan", markdown: "Back to [[New plan#Top]]." });
  });

  it("writes by id where the title would not be sure to open the page", async () => {
    const { scope, documentId, pages } = await renamed("Runbook");
    await hubDocument(pool, scope, "runbook", "another");
    await service.update(owner, documentId, { from: "Old plan", to: "Runbook" });
    expect((await current(pages.Linker)).markdown).toBe(`See [[kh:doc:${documentId}|Runbook]].`);
    expect(await backlinks(documentId)).toEqual(["Linker"]);
  });

  it("keeps a page's title with its H1, and the links to a heading that held one", async () => {
    const scope = await setupLinkScope(pool);
    const target = await hubDocument(pool, scope, "Old plan", "the plan");
    const named = await hubDocument(pool, scope, "About [[Old plan]]", "# About [[Old plan]]\n\n## Why [[Old plan]]\n\ntext");
    const typed = await hubDocument(pool, scope, "Typed title", "# About [[Old plan]]");
    await reviseHubDocument(pool, target.documentId, target.revisionId, "New plan", "the plan");

    await service.update(owner, target.documentId, all);

    const after = await current(named.documentId);
    expect(after.title).toBe("About [[New plan]]");
    expect(after.metadata.khHeadingAliasesV1).toEqual(expect.arrayContaining([["why-old-plan", "why-new-plan"]]));
    expect(await current(typed.documentId)).toMatchObject({ title: "Typed title", markdown: "# About [[New plan]]" });
  });

  it("leaves the title of a page whose H1 says what it said", async () => {
    const { documentId, pages } = await renamed("New plan", {
      Guide: "# [Guide][1]\n\nSee [[Old plan]].\n\n[1]: https://example.com",
      Untitled: "# Heading\n\nSee [[Old plan]].",
    });
    expect((await service.update(owner, documentId, all)).updated).toHaveLength(2);
    expect(await current(pages.Guide)).toMatchObject({ title: "Guide", markdown: expect.stringContaining("[[New plan]]") });
    expect(await current(pages.Untitled)).toMatchObject({ title: "Untitled", markdown: expect.stringContaining("[[New plan]]") });
  });

  it("keeps the title an Agent Documents page has in its metadata", async () => {
    const { scope, documentId, pages } = await renamed("New plan", { "From an agent": "# About [[Old plan]]" });
    await pool.query("UPDATE knowledge_sources SET source_role='AGENT_DOCUMENTS' WHERE id=?", [scope.hubSourceId]);
    await reviseHubDocument(pool, pages["From an agent"], (await current(pages["From an agent"])).id, "From an agent", "# About [[Old plan]]\n");
    expect((await service.update(owner, documentId, all)).updated).toHaveLength(1);
    expect(await current(pages["From an agent"])).toMatchObject({ title: "From an agent", markdown: "# About [[New plan]]\n", metadata: { title: "From an agent" } });
  });

  it("refuses a title the page does not have any more, before anything is written", async () => {
    const { documentId, pages } = await renamed("Third name");
    const before = (await current(pages.Linker)).id;
    await expect(service.update(owner, documentId, all)).rejects.toBeInstanceOf(RevisionConflictError);
    expect((await current(pages.Linker)).id).toBe(before);
  });

  it("does part of the work per request, and goes on from where it stopped", async () => {
    const bodies = Object.fromEntries(["A", "B", "C", "D", "E"].map((name) => [name, "[[Old plan]]"]));
    const { documentId, pages } = await renamed("New plan", bodies);
    const few = new TitleLinkService(new MariaDbUnitOfWork(pool), hub, { pages: 2 });
    const done: string[] = [];
    let after: string | undefined, requests = 0;
    do {
      const result = await few.update(owner, documentId, { ...all, after });
      requests += 1;
      expect(result.updated.length).toBeLessThanOrEqual(2);
      done.push(...result.updated.map((page) => page.documentId));
      after = result.next ?? undefined;
    } while (after);
    expect(requests).toBe(3);
    expect(done.sort()).toEqual(Object.values(pages).sort());
    // Out of time, a request still does one page, so it always gets on.
    resetLinkOwner();
    const { documentId: other } = await renamed("New plan", bodies);
    const slow = await new TitleLinkService(new MariaDbUnitOfWork(pool), hub, { milliseconds: 0 }).update(owner, other, all);
    expect(slow.updated).toHaveLength(1);
    expect(slow.next).toBe(slow.updated[0].documentId);
  });

  it("says so when a link of a page it wrote is left as it was", async () => {
    // Written with a character reference, a link reads the same and is not found in the source text.
    const { documentId, pages } = await renamed("New plan", { Linker: "[[Old&#32;plan]] and [[Old plan]]", Only: "[[Old&#32;plan]]" });
    const result = await service.update(owner, documentId, all);
    expect(result.updated.map((page) => page.documentId)).toEqual([pages.Linker]);
    expect(result.skipped.map(({ title, reason }) => [title, reason]).sort()).toEqual([["Linker", "NOT_WRITTEN"], ["Only", "NOT_WRITTEN"]]);
    expect((await current(pages.Linker)).markdown).toBe("[[Old&#32;plan]] and [[New plan]]");
  });

  it("reports what is done when a later page fails, and the failure when nothing is", async () => {
    const { documentId, pages } = await renamed("New plan", { A: "[[Old plan]]", B: "[[Old plan]]" });
    const [first, second] = Object.values(pages).sort();
    const failing = new TitleLinkService(new MariaDbUnitOfWork(pool), {
      createRevision: async (caller, input: CreateRevisionInput) => {
        if (input.documentId === second) throw new Error("The database went away.");
        return hub.createRevision(caller, input);
      },
    });
    const result = await failing.update(owner, documentId, all);
    expect(result).toMatchObject({ updated: [{ documentId: first }], next: first });
    await expect(failing.update(owner, documentId, { ...all, after: result.next! })).rejects.toThrow("The database went away.");
  });

  /** The service over a command service where somebody else saves the page first, `times` times. */
  function interrupted(times: number) {
    let left = times;
    return new TitleLinkService(new MariaDbUnitOfWork(pool), {
      createRevision: async (caller, input: CreateRevisionInput) => {
        if (left-- > 0) {
          const now = await current(input.documentId);
          await hub.createRevision(caller, { documentId: input.documentId, expectedCurrentRevisionId: now.id, title: now.title, markdown: `${now.markdown} More.`, metadata: {} });
        }
        return hub.createRevision(caller, input);
      },
    });
  }

  it("keeps what somebody saved in between", async () => {
    const { documentId, pages } = await renamed();
    expect((await interrupted(1).update(owner, documentId, all)).updated).toHaveLength(1);
    expect((await current(pages.Linker)).markdown).toBe("See [[New plan]]. More.");
  });

  it("gives up on a page that goes on changing, and says so", async () => {
    const { documentId, pages } = await renamed();
    const result = await interrupted(9).update(owner, documentId, all);
    expect(result).toMatchObject({ updated: [], skipped: [{ documentId: pages.Linker, title: "Linker", reason: "CHANGED" }], next: null });
    expect((await current(pages.Linker)).markdown).toContain("[[Old plan]]");
  });
});
