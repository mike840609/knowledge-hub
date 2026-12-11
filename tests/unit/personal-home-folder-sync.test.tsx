import { describe, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PersonalHome, isNewNoteKey } from "@/components/knowledge/personal-home";
const shortcuts = vi.hoisted(() => ({ value: { favorites: [] as string[], recent: [] as string[] } as { favorites: string[]; recent: string[]; openedAt?: Record<string, string>; ready?: boolean } }));
const authorization = vi.hoisted(() => ({ canWrite: true, lifecycleState: "ACTIVE" }));
vi.mock("@/components/knowledge/use-document-shortcuts", () => ({
  useDocumentShortcuts: () => ({ shortcuts: shortcuts.value, update: () => {}, ready: shortcuts.value.ready }),
  documentShortcutKey: (a: string, b: string) => `${a}:${b}`,
}));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({
    confirmed: true,
    access: { actions: { canImport: true, canWrite: authorization.canWrite }, workspace: { lifecycleState: authorization.lifecycleState } },
  }),
}));
vi.mock("@/components/actions/action-menu", () => ({
  useActionRunner: () => () => {},
  RowContextMenu: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  RowActionsTrigger: () => null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/knowledge/share-link-dialog", () => ({
  ShareLinkDialogHost: () => null,
}));
beforeEach(() => { shortcuts.value = { favorites: [], recent: [] }; authorization.canWrite = true; authorization.lifecycleState = "ACTIVE"; });

const doc = (id: string, over = {}) => ({ sourceId: "src", documentId: id, title: `Doc ${id}`, ownership: "HUB_MANAGED" as const, status: "ACTIVE" as const, sourceStatus: "ACTIVE" as const, updatedAt: "2026-10-09T00:00:00.000Z", ...over });

it("leads with the work lists, searches through ⌘K and leaves the change feed to /updates", () => {
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} />);
  // The search bar is a button that opens the ⌘K palette, never a second search field.
  expect(html).not.toContain('role="search"');
  expect(html).not.toContain("<input");
  expect(html).toContain('aria-label="Search articles and notes ⌘K"');
  expect(html.indexOf('aria-label="Search articles and notes ⌘K"')).toBeLessThan(html.indexOf('id="home-recent"'));
  // The ⌘K hint takes 13px in the 40px search bar, not the 11px default.
  expect(html).toMatch(/<kbd class="[^"]*text-body-sm[^"]*">⌘K<\/kbd>/);
  expect(html).not.toContain("/sources/import");
  expect(html).toContain("Create document");
  expect(html).toContain('aria-labelledby="home-recent"');
  expect(html).toContain('aria-labelledby="home-favorites"');
  expect(html.indexOf('id="home-recent"')).toBeLessThan(html.indexOf('id="home-favorites"'));
  expect(html).not.toContain('id="home-drafts"');
  expect(html).not.toContain('aria-label="Updates"');
  expect(html).not.toContain('role="tablist"');
  expect(html).not.toContain("Needs attention");
  expect(html).not.toContain("Browse knowledge");
  expect(html).toContain("Documents you edit or open will appear here.");
  expect(html).toContain("Star a document to keep it here.");
  // An empty queue renders no section at all: silence, not a sentence about silence.
  expect(html).not.toContain("home-needs-you");
  expect(html).not.toContain("No new comments or replies.");
  expect(html).not.toContain("Open Inbox");
});

it("puts drafts above Recent, counted in the accent, and edits in muted text", () => {
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a"), doc("b", { updatedAt: "2026-10-01T00:00:00.000Z" })]} drafts={[{ key: "draft:a", title: "Doc a", sourceId: "src", updatedAt: "2026-10-02T00:00:00.000Z" }]} />);
  const drafts = html.slice(html.indexOf('id="home-drafts"'), html.indexOf('id="home-recent"'));
  expect(html.indexOf('id="home-drafts"')).toBeGreaterThan(-1);
  expect(drafts).toContain('href="/w/ws/knowledge/src/a"');
  expect(drafts).toMatch(/text-kh-selected-text[^"]*"> 1</);
  const recent = html.slice(html.indexOf('id="home-recent"'), html.indexOf('id="home-favorites"'));
  expect(recent).toContain('href="/w/ws/knowledge/src/b"');
  expect(recent).not.toContain('href="/w/ws/knowledge/src/a"');
  // The event is visible text beside the short time, not tooltip-only.
  expect(recent).toContain('>Edited </span>');
  expect(recent).not.toContain('sr-only">Edited');
  expect(recent).toMatch(/<time [^>]*title="Edited Oct 1, 2026/);
});

it("links an archived document's draft to recovery, not the editor", () => {
  const html = renderToStaticMarkup(
    <PersonalHome
      workspaceId="ws"
      documents={[doc("a", { status: "ARCHIVED" })]}
      drafts={[{ key: "draft:a", title: "Doc a", sourceId: "src", updatedAt: "2026-10-02T00:00:00.000Z" }]}
    />,
  );
  const drafts = html.slice(html.indexOf('id="home-drafts"'), html.indexOf('id="home-recent"'));
  expect(drafts).toContain('href="/w/ws/knowledge/drafts/src/a"');
  expect(drafts).toContain("Original document archived");
  expect(drafts).not.toContain("/edit");
});

it("links read-only active drafts to recovery", () => {
  authorization.canWrite = false;
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a")]} drafts={[{ key: "draft:a", title: "Doc a", sourceId: "src", updatedAt: "2026-10-02T00:00:00.000Z" }]} />);
  expect(html).toContain('href="/w/ws/knowledge/drafts/src/a"');
});

it("links source-managed drafts to recovery even when the workspace is writable", () => {
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a", { ownership: "SOURCE_MANAGED" })]} drafts={[{ key: "draft:a", title: "Doc a", sourceId: "src", updatedAt: "2026-10-02T00:00:00.000Z" }]} />);
  expect(html).toContain('href="/w/ws/knowledge/drafts/src/a"');
});

it("still offers the getting-started guide when every document is archived", () => {
  const html = renderToStaticMarkup(
    <PersonalHome workspaceId="ws" documents={[doc("a", { status: "ARCHIVED" })]} drafts={[]} guidanceDismissed />,
  );
  expect(html).toContain("Show getting started guide");
});

it("lists favourites in the rail, in favourites order, counted in the header", () => {
  shortcuts.value = { favorites: ["src:b", "src:a"], recent: [] };
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a", { ownership: "SOURCE_MANAGED" }), doc("b", { ownership: "SOURCE_MANAGED" })]} drafts={[]} favoritesCount={2} />);
  const favorites = html.slice(html.indexOf('id="home-favorites"'));
  expect(favorites.indexOf("Doc b")).toBeLessThan(favorites.indexOf("Doc a"));
  expect(favorites).toContain("Remove favorite: Doc b");
  expect(favorites).toContain("> 2<");
  expect(favorites).not.toContain("Star a document to keep it here.");
  expect(favorites).not.toContain("Starred documents open from the star menu");
});

it("caps the favourites rail at five rows behind an inline expand", () => {
  shortcuts.value = { favorites: Array.from({ length: 7 }, (_, n) => `src:d${n}`), recent: [] };
  const docs = Array.from({ length: 7 }, (_, n) => doc(`d${n}`, { ownership: "SOURCE_MANAGED" }));
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={docs} drafts={[]} />);
  const favorites = html.slice(html.indexOf('id="home-favorites"'));
  expect(favorites.match(/data-list-row/g)).toHaveLength(5);
  expect(favorites).toContain(">Show 2 more<");
  expect(favorites).toContain("> 7<");
});

it("counts favourites from the server until this device's shortcuts are ready, then live", () => {
  shortcuts.value = { favorites: ["src:a"], recent: [] };
  const pending = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a")]} drafts={[]} favoritesCount={3} />);
  expect(pending.slice(pending.indexOf('id="home-favorites"'))).toContain("> 3<");
  shortcuts.value = { favorites: ["src:a"], recent: [], ready: true };
  const live = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a")]} drafts={[]} favoritesCount={3} />);
  expect(live.slice(live.indexOf('id="home-favorites"'))).toContain("> 1<");
});

it("offers inline guide recovery only when dismissed and the workspace has no documents", () => {
  const render = (dismissed: boolean, documents: React.ComponentProps<typeof PersonalHome>["documents"] = []) =>
    renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={documents} drafts={[]} guidanceDismissed={dismissed} />);
  expect(render(true)).toContain("Show getting started guide");
  expect(render(false)).not.toContain("Show getting started guide");
  expect(render(true, [{ sourceId: "source", documentId: "doc", title: "Unread note", ownership: "HUB_MANAGED", status: "ACTIVE", sourceStatus: "ACTIVE", updatedAt: "2026-10-09T00:00:00Z" }])).not.toContain("Show getting started guide");
});

it("puts source reminders and unread comments in the Needs you queue, before Recent", () => {
  const reminders = [{ sourceId: "s1", sourceName: "Folder", status: "old" as const, previewId: null, lastImportedAt: null }];
  const notices = [{ id: "n1", workspaceId: "ws", sourceId: "src", documentId: "a", threadId: "t1", commentId: "c1", documentTitle: "Plan", authorName: "Ana", excerpt: "Looks good", createdAt: "2026-10-18T00:00:00.000Z", readAt: null, threadStatus: "OPEN" as const }];
  const withReminders = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} reminders={reminders} />);
  expect(withReminders).toContain('aria-labelledby="home-needs-you"');
  const withNotices = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} notices={notices} noticesTotal={1} />);
  expect(withReminders.indexOf('id="home-needs-you"')).toBeLessThan(withReminders.indexOf('id="home-recent"'));
  expect(withNotices).not.toContain("Needs attention");
  expect(withNotices).not.toContain("No new comments or replies.");
  const queue = withNotices.slice(withNotices.indexOf('id="home-needs-you"'), withNotices.indexOf('id="home-recent"'));
  expect(queue).toContain("Ana: Looks good");
  expect(queue).toMatch(/> 1</);
});

it("labels an untimed recent as Opened without a time", () => {
  shortcuts.value = { favorites: [], recent: ["src:a"] };
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a", { ownership: "SOURCE_MANAGED" })]} drafts={[]} />);
  expect(html).toContain('href="/w/ws/knowledge/src/a"');
  expect(html).toMatch(/text-kh-text-muted[^"]*">Opened/);
});

it("shows the document's page icon in Recent and Favorites", () => {
  shortcuts.value = { favorites: ["src:b"], recent: ["src:a"] };
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a", { pageIcon: "📌" }), doc("b", { pageIcon: "🧭" })]} drafts={[]} favoritesCount={1} />);
  const recent = html.slice(html.indexOf('id="home-recent"'), html.indexOf('id="home-favorites"'));
  const favorites = html.slice(html.indexOf('id="home-favorites"'));
  expect(recent).toContain("📌");
  expect(favorites).toContain("🧭");
});

it("names a document's source only when Home spans more than one source", () => {
  const one = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a", { sourceName: "Notes" }), doc("b", { sourceName: "Notes" })]} drafts={[{ key: "draft:new", title: "Fresh", sourceId: null, updatedAt: "2026-10-02T00:00:00.000Z" }]} />);
  expect(one).not.toContain(">Notes<");
  expect(one).not.toContain("Continue writing");
  const two = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[doc("a", { sourceName: "Notes" }), doc("b", { sourceId: "team", sourceName: "Team wiki", sourcePath: "guides/setup.md" })]} drafts={[]} />);
  expect(two).toContain(">Notes<");
  expect(two).toContain(">Team wiki · guides<");
});

// Home path and tree star spec (2026-12-10) §1: provenance names the folder that holds a document, never its file.
it("shows the folder that holds a synced document, not its file", () => {
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[
    doc("a", { sourceName: "Notes" }),
    doc("b", { sourceId: "team", sourceName: "Team wiki", sourcePath: "development/guides/local-setup.zh-TW.md" }),
    doc("c", { sourceId: "root", sourceName: "Root wiki", sourcePath: "readme.md" }),
  ]} drafts={[]} />);
  expect(html).toContain(">Team wiki · development/guides<");
  expect(html).toContain(">Root wiki<");
  expect(html).not.toContain(".md");
});

it("names a source only where it changes from the row above", () => {
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[
    doc("a", { sourceName: "Notes", updatedAt: "2026-10-09T00:00:00.000Z" }),
    doc("b", { sourceName: "Notes", updatedAt: "2026-10-08T00:00:00.000Z" }),
    doc("c", { sourceId: "team", sourceName: "Team wiki", updatedAt: "2026-10-07T00:00:00.000Z" }),
    doc("d", { sourceName: "Notes", updatedAt: "2026-10-06T00:00:00.000Z" }),
  ]} drafts={[]} />);
  const recent = html.slice(html.indexOf('id="home-recent"'), html.indexOf('id="home-favorites"'));
  // a names Notes, b repeats it and stays quiet, c changes to Team wiki, d changes back.
  expect(recent.match(/>Notes</g)).toHaveLength(2);
  expect(recent.match(/>Team wiki</g)).toHaveLength(1);
});

it("shows the first eight recent rows and offers the rest behind Show more", () => {
  const many = Array.from({ length: 11 }, (_, n) => doc(`d${n}`, { updatedAt: `2026-10-${String(n + 1).padStart(2, "0")}T00:00:00.000Z` }));
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={many} drafts={[]} />);
  const recent = html.slice(html.indexOf('id="home-recent"'), html.indexOf('id="home-favorites"'));
  expect(recent.match(/data-list-row/g)).toHaveLength(8);
  expect(recent).toContain(">Show 3 more<");
  const few = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={many.slice(0, 8)} drafts={[]} />);
  expect(few).not.toContain("Show ");
});

it("caps Drafts at five rows behind an inline expand and shows no Tasks placeholder", () => {
  const seven = Array.from({ length: 7 }, (_, n) => doc(`d${n}`));
  const drafts = seven.map((d, n) => ({ key: `draft:d${n}`, title: `Doc d${n}`, sourceId: "src", updatedAt: `2026-10-0${n + 1}T00:00:00.000Z` }));
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={seven} drafts={drafts} />);
  const section = html.slice(html.indexOf('id="home-drafts"'), html.indexOf('id="home-recent"'));
  expect(section.match(/data-list-row/g)).toHaveLength(5);
  expect(section).toContain(">Show 2 more<");
  expect(section).toMatch(/text-kh-selected-text[^"]*"> 7</);
  expect(html).not.toContain("Browse results from coding agents.");
});

it("shows agent results when the server passes tasks, and none otherwise", () => {
  const tasks = [{ taskResultId: "t1", title: "Migrate config", agent: "claude-code", verificationStatus: "failed", completedAt: "2026-10-18T00:00:00.000Z" }];
  const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} tasks={tasks} />);
  expect(html).toContain('aria-labelledby="home-agent-results"');
  expect(html).toContain('href="/w/ws/tasks/t1"');
  expect(html).toContain("Migrate config");
  expect(html).toContain("Failed");
  expect(html).toContain("Open Tasks");
  const bare = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} />);
  expect(bare).not.toContain("home-agent-results");
  expect(bare).not.toContain("Open Tasks");
});

describe("C on Home opens a new note", () => {
  /** A target whose closest() answers for the selectors it is "inside". */
  const inside = (...matches: string[]) => ({ closest: (selector: string) => (matches.some(m => selector.includes(m)) ? {} : null) });
  const press = (over: Partial<Parameters<typeof isNewNoteKey>[0]> = {}) => isNewNoteKey({
    key: "c", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, defaultPrevented: false, target: inside(), ...over,
  });

  it("answers c on the page, and C with caps lock", () => {
    expect(press()).toBe(true);
    expect(press({ key: "C" })).toBe(true);
    expect(press({ target: null })).toBe(true);
  });

  it("leaves a letter typed into a field, an editor, a menu or a dialog alone", () => {
    for (const where of ["input", "textarea", "contenteditable", '[role="menu"]', '[role="dialog"]']) expect(press({ target: inside(where) })).toBe(false);
  });

  it("leaves the search bar alone, where a key means search", () => {
    expect(press({ target: inside("data-home-search") })).toBe(false);
  });

  it("never fires mid-composition, on a held key, or with a modifier (⌘C copies)", () => {
    expect(press({ isComposing: true })).toBe(false);
    expect(press({ keyCode: 229 })).toBe(false);
    expect(press({ repeat: true })).toBe(false);
    expect(press({ metaKey: true })).toBe(false);
    expect(press({ ctrlKey: true })).toBe(false);
    expect(press({ altKey: true })).toBe(false);
    expect(press({ shiftKey: true, key: "C" })).toBe(false);
  });

  it("answers only c, and not a key something else already took", () => {
    expect(press({ key: "e" })).toBe(false);
    expect(press({ key: "/" })).toBe(false);
    expect(press({ defaultPrevented: true })).toBe(false);
  });

  it("names the key on Create document and marks the search bar", () => {
    const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} />);
    expect(html).toMatch(/<a [^>]*href="\/w\/ws\/knowledge\/new"[^>]*aria-keyshortcuts="C"|<a [^>]*aria-keyshortcuts="C"[^>]*href="\/w\/ws\/knowledge\/new"/);
    expect(html).toMatch(/<button [^>]*data-home-search/);
  });

  // Launcher audit (WCAG 2.5.8, target size): section links use the shared control contract.
  const withQueueAndTasks = () => renderToStaticMarkup(
    <PersonalHome
      workspaceId="ws" documents={[]} drafts={[]}
      notices={[{ id: "n1", workspaceId: "ws", sourceId: "src", documentId: "a", threadId: "t1", commentId: "c1", documentTitle: "Plan", authorName: "Ana", excerpt: "Looks good", createdAt: "2026-10-18T00:00:00.000Z", readAt: null, threadStatus: "OPEN" as const }]}
      noticesTotal={1}
      tasks={[{ taskResultId: "t1", title: "Migrate config", agent: "claude-code", verificationStatus: "passed", completedAt: "2026-10-18T00:00:00.000Z" }]}
    />,
  );

  it("gives the Open Inbox link a 32px target", () => {
    expect(withQueueAndTasks()).toMatch(/<a[^>]*class="[^"]*min-h-8[^"]*"[^>]*>Open Inbox</);
  });

  // The section links were two sizes (caption and body); they are one look.
  it("sets Open Inbox and Open Tasks in the same class", () => {
    const html = withQueueAndTasks();
    const classOf = (label: string) => new RegExp(`<a[^>]*class="([^"]*)"[^>]*>${label}<`).exec(html)?.[1];
    expect(classOf("Open Inbox")).toBeDefined();
    expect(classOf("Open Tasks")).toBe(classOf("Open Inbox"));
  });

  // Launcher audit (axe `label-content-name-mismatch`): the field is announced as "Search
  // articles and notes", so an ellipsis and a ⌘K badge drawn beside that text are visible
  // characters the name does not contain. The shortcut is exposed as a key shortcut too, and the
  // ellipsis says nothing a button label needs to say.
  it("names the whole visible label of the search field, ⌘K included", () => {
    const html = renderToStaticMarkup(<PersonalHome workspaceId="ws" documents={[]} drafts={[]} />);
    const field = html.slice(html.indexOf("data-home-search"), html.indexOf("Create document"));
    // A label whose name skips the badge reads as a different label to a speech user.
    expect(field).toContain('aria-label="Search articles and notes ⌘K"');
    expect(field).toContain('aria-keyshortcuts="Meta+K Control+K"');
    expect(field).not.toContain("…");
    // The rule joins visible text nodes with no separator, so the space before the badge is real.
    expect(field).toMatch(/notes<\/span> <kbd/);
  });
});

