import { documentViewPath, workspacePath } from "@/lib/hub-paths";
import type { WorkspaceActions } from "@/server/workspace-access";

/**
 * The one list of what a reader can do, and where each of those things is
 * allowed to appear.
 *
 * Before this module every action was welded to whichever screen happened to
 * show it — Edit to the document header, Import to the empty state, Archive to
 * the settings panel — and nothing could enumerate them. The palette, the row
 * menu and the empty state each need the same answer to the same question
 * (who, in what situation, may do what to what), so they read it from here
 * rather than deciding it three times and agreeing by luck.
 *
 * This module is deliberately free of React, routing and icons: it returns
 * data. Surfaces turn that data into rows. That is what makes the availability
 * rules testable without a DOM, which matters because they are the part that
 * is easy to get quietly wrong.
 */

export type ActionId =
  | "navigate.toggle-nav"
  | "navigate.home"
  | "navigate.inbox"
  | "navigate.updates"
  | "navigate.shares"
  | "navigate.agents"
  | "navigate.tasks"
  | "navigate.agent-context"
  | "document.agent-context"
  | "navigate.search"
  | "navigate.graph"
  | "navigate.sources"
  | "navigate.insights"
  | "navigate.help"
  | "create.document"
  | "create.named-document"
  | "create.folder"
  | "create.import"
  | "document.export"
  | "document.export-images"
  | "document.open-side-peek"
  | "document.open-new-tab"
  | "document.copy-link"
  | "document.duplicate"
  | "document.share"
  | "document.favorite"
  | "document.focus-mode"
  | "document.details"
  | "document.backlinks"
  | "document.move"
  | "document.lock"
  | "document.unlock"
  | "document.archive"
  | "document.restore"
  | "folder.new-document"
  | "folder.new-folder"
  | "folder.rename"
  | "folder.move"
  | "folder.share"
  | "source.share"
  | "folder.archive"
  | "folder.restore";

export type ActionGroup = "navigate" | "create" | "document" | "folder";

/**
 * What the reader is doing when they pick a row action: the row menu's own grouping. It is not
 * `ActionGroup`, which is the palette's (what an action is *about*); neither stands in for the other.
 * `keep` keeps the document or passes it on (favorite, copy link, share) and changes nothing in it;
 * `edit` changes where it is or what may be done to it.
 */
export type ActionSection = "open-in" | "keep" | "export" | "edit" | "remove";

/**
 * Where an action may be offered. A surface renders nothing it did not ask for. `create` is the
 * sidebar's menu of things to start, which is not the palette: it offers what can be *made*, and
 * nothing that can be *found*.
 */
export type ActionSurface = "palette" | "row" | "empty" | "create";

/** Named rather than imported so this module stays free of component imports. */
export type ActionIconName =
  | "inbox"
  | "updates"
  | "tasks"
  | "insights"
  | "help"
  | "new-tab"
  | "side-peek"
  | "expand"
  | "home"
  | "agent"
  | "copy-link"
  | "duplicate"
  | "sidebar"
  | "search"
  | "graph"
  | "sources"
  | "create"
  | "import"
  | "open"
  | "edit"
  | "share"
  | "favorite"
  | "details"
  | "backlinks"
  | "new-document"
  | "new-folder"
  | "rename"
  | "move"
  | "archive"
  | "restore"
  | "lock"
  | "unlock";

export type ActionCommand =
  | "document.toggle-favorite"
  | "document.toggle-focus-mode"
  | "document.open-details"
  | "document.open-share"
  | "document.open-links"
  | "document.duplicate"
  | "document.lock"
  | "document.unlock"
  | "document.archive"
  | "document.restore";

/** What a folder row can be asked to do that needs a request to the server, or a name from the reader. */
export type FolderCommand = "folder.rename" | "folder.share" | "folder.archive" | "folder.restore";

export type ActionEffect =
  /** Downloads the saved document, so what is unsaved on its open page is saved first (`document-flush`). */
  | { kind: "download"; href: string; documentId: string }
  /** Collapses or expands the app shell's navigation (or, where there is no rail, opens the menu). */
  | { kind: "toggle-nav" }
  /** `reads`: the page there works on this saved document, so its open page is saved first (`document-flush`). */
  | { kind: "navigate"; href: string; reads?: string }
  /** Leaves this tab where it is; what a middle-click on the row's link does. */
  | { kind: "open-new-tab"; href: string }
  /** Asks the shell to show this document in a side peek, leaving the open document where it is. */
  | { kind: "side-peek"; documentId: string; sourceId: string }
  /** A path, not a URL: the origin is the browser's to supply, not this module's. */
  | { kind: "copy-link"; href: string }
  | { kind: "command"; command: ActionCommand; documentId: string; sourceId: string; label?: string }
  /**
   * Asks for a name and makes a folder: at the top of the Notes source when `parentId` is null,
   * inside that folder otherwise. `sourceId` is the parent's, or null for the default source.
   */
  | { kind: "create-folder"; sourceId: string | null; parentId: string | null; parentLabel: string | null }
  /** Opens the share dialog for a whole Source's live tree. */
  | { kind: "share-source"; sourceId: string; label: string }
  | { kind: "folder-command"; command: FolderCommand; nodeId: string; sourceId: string; label: string }
  /** Asks for a place — a folder, or the top level — and moves the node there, last. */
  | { kind: "move"; sourceId: string; label: string; node: { type: "document"; documentId: string } | { type: "folder"; nodeId: string } };

/**
 * Collapse or expand the navigation. The one binding for it: the app shell reads the key from here, the
 * button that does the same thing takes its `aria-keyshortcuts` from here, and the palette shows it
 * beside the action. ⌘\ rather than ⌘/, which the document composer already has for switching between
 * the rendered editor and the Markdown source, and rather than ⌘B, which is bold there.
 */
export const NAV_TOGGLE_SHORTCUT = "Meta+\\ Control+\\";

/**
 * Comment on the selected text of a document under review: ⌘⌥M on macOS, Ctrl+Alt+M elsewhere, as
 * Google Docs binds it. Read by `useCommentShortcut` and the owner's editor toolbar (`isCommentShortcut`,
 * which matches the key by position: with ⌥ a Mac types "µ" for M), and shown on the Comment buttons.
 * No editor keymap uses Mod-Alt-M (`notion-keys.ts` takes Mod-Alt-0…8).
 */
export const COMMENT_SHORTCUT = "Meta+Alt+M Control+Alt+M";

export const FOCUS_MODE_SHORTCUT = "Meta+Shift+F Control+Shift+F";

export type Action = {
  id: ActionId;
  /** Imperative, and complete on its own: a palette row has no surrounding context. */
  label: string;
  group: ActionGroup;
  icon: ActionIconName;
  /** Extra words the palette matches on, so "new" finds "Create document". */
  keywords: readonly string[];
  /** `aria-keyshortcuts` spelling, where one exists. */
  shortcut?: string;
  /** The row menu's section; set on every action that has the `row` surface. */
  section?: ActionSection;
  surfaces: readonly ActionSurface[];
  effect: ActionEffect;
  /**
   * What choosing it leads to, in one line, for the places a reader is choosing how to start: a
   * folder import stays read-only and a written document stays editable, and the label says neither.
   */
  detail?: string;
};

/**
 * The document an action would act on. Ownership and status are carried
 * because they answer a different question from workspace access: a viewer
 * with `canWrite` still may not edit `SOURCE_MANAGED` content.
 */
export type ActionTarget = {
  documentId: string;
  sourceId: string;
  label: string;
  ownership: "SOURCE_MANAGED" | "HUB_MANAGED";
  /**
   * ACTIVE only when the document *and* its source are: an archived collection's documents read as
   * archived, because nothing may be done to them. Which of the two it is matters for exactly one
   * thing, restoring, so the source's own state is here as well.
   */
  status: "ACTIVE" | "ARCHIVED";
  sourceStatus: "ACTIVE" | "ARCHIVED";
  /** A historical revision is a reading view: it is not the document's current state. */
  revision: "CURRENT" | "HISTORICAL";
  revisionNo?: number;
  /** The Hub folder the document is in, or none at the top level: where "Create document" puts the next one. */
  folder?: { id: string; label: string } | null;
  favorite: boolean;
  /**
   * Whether the page is locked (page lock design), where the surface knows it: the document header and the palette
   * do. A tree row does not, so it offers neither Lock nor Unlock, rather than guessing which one is true.
   */
  locked?: boolean;
  /** Whether the document shows uploaded images, where the surface knows it: again the header and the palette. */
  showsImages?: boolean;
};

/**
 * The folder an action would act on. A folder is a place in one source's tree, so what may be done
 * to it follows the same three axes as a document: the caller, the source's ownership, and its own
 * state — plus the state of the source it is in, which is why that is carried too.
 */
export type FolderTarget = {
  nodeId: string;
  sourceId: string;
  label: string;
  ownership: "SOURCE_MANAGED" | "HUB_MANAGED";
  /** The folder's own lifecycle. */
  status: "ACTIVE" | "ARCHIVED";
  sourceStatus: "ACTIVE" | "ARCHIVED";
};

/** A Source header row's own target; sharing it is the owner's act on an active source of their My Space. */
export type SourceTarget = { sourceId: string; label: string; status: "ACTIVE" | "ARCHIVED" };

export type ActionContext = {
  workspaceId: string;
  /** The server says the caller owns this My Space. Sharing is an owner's act, not a member's. */
  isPersonalOwner: boolean;
  /** Capabilities as the server derived them — never a claim read off the URL. */
  can: Pick<
    WorkspaceActions,
    "canWrite" | "canImport" | "canSearch" | "canInspectSources"
  >;
  /** False while an access re-check is in flight; nothing that mutates is offered then. */
  confirmed: boolean;
  /** Carried through so a link out of an archived view stays in that view. */
  includeArchived?: boolean;
  /**
   * Set by the empty state, which is by definition someone's first look at a
   * workspace with nothing in it. It only changes wording, and only there —
   * "your first" would be a lie in a palette opened on a full workspace.
   */
  onboarding?: boolean;
  target?: ActionTarget;
  /** A folder row's own target; a surface has a document or a folder to describe, not both. */
  folder?: FolderTarget;
  /** A source header row's target. */
  source?: SourceTarget;
};

/** The same key opens a document from the palette and from page lists. */
export const ROW_PEEK_SHORTCUT = "Alt+Enter";

export function sidePeekAction({ documentId, sourceId }: Pick<ActionTarget, "documentId" | "sourceId">): Action {
  return {
    id: "document.open-side-peek",
    label: "Open in side peek",
    group: "document",
    icon: "side-peek",
    keywords: ["peek", "preview", "side"],
    section: "open-in",
    surfaces: ["row"],
    effect: { kind: "side-peek", documentId, sourceId },
  };
}

function openInNewTabAction(documentHref: string): Action {
  return {
    id: "document.open-new-tab",
    label: "Open in new tab",
    group: "document",
    icon: "new-tab",
    keywords: ["tab", "window"],
    section: "open-in",
    surfaces: ["row"],
    effect: { kind: "open-new-tab", href: documentHref },
  };
}

function copyLinkAction(documentHref: string): Action {
  return {
    id: "document.copy-link",
    label: "Copy private link",
    group: "document",
    icon: "copy-link",
    keywords: ["copy link", "share", "url", "address"],
    section: "keep",
    // The palette's target is the document being read, so this is also
    // "copy a link to this page" — which has no other home.
    surfaces: ["palette", "row"],
    effect: { kind: "copy-link", href: documentHref },
  };
}

function favoriteAction(target: Pick<ActionTarget, "sourceId" | "documentId">, favorite: boolean): Action {
  return {
    id: "document.favorite",
    label: favorite ? "Remove from favorites" : "Add to favorites",
    group: "document",
    icon: "favorite",
    keywords: ["star", "bookmark"],
    section: "keep",
    surfaces: ["palette", "row"],
    effect: {
      kind: "command",
      command: "document.toggle-favorite",
      documentId: target.documentId,
      sourceId: target.sourceId,
    },
  };
}

export type ReadingTarget = Pick<ActionTarget, "sourceId" | "documentId"> & { href: string; archived?: boolean };

/** Reading lists know the exact link, but have neither editing grants nor a revision to mutate. */
export function documentReadingActions(target: ReadingTarget, favorite: boolean | undefined): Action[] {
  const actions = [openInNewTabAction(target.href), copyLinkAction(target.href)];
  if (target.archived) return actions;
  actions.unshift(sidePeekAction(target));
  if (favorite !== undefined) actions.push(favoriteAction(target, favorite));
  return actions;
}

/**
 * Availability has three axes, and conflating them is the mistake this
 * codebase is most exposed to:
 *
 *   1. workspace capability — `canWrite`, `canImport`, …
 *   2. source ownership — `SOURCE_MANAGED` content is read-only in the Hub
 *      however capable the caller is
 *   3. target state — an archived document offers reading, not editing
 *
 * And the rule that outranks all three: this decides what is *shown*. The
 * application service decides what *happens*. An action hidden here must
 * still be refused by the server, because knowing an ID is not authorization.
 */
export function availableActions(context: ActionContext): readonly Action[] {
  const { workspaceId, can, confirmed, target, folder, source } = context;
  const archived = context.includeArchived === true;
  const actions: Action[] = [];
  // Each page a reader can reach by pointer is reachable here too, gated where the page itself answers
  // (2026-12-24-navigation-findability-design.md §1).
  const go = (id: ActionId, label: string, icon: ActionIconName, href: string, keywords: string[]): Action =>
    ({ id, label, group: "navigate", icon, keywords, surfaces: ["palette"], effect: { kind: "navigate", href } });
  const page = (path: string) => workspacePath(workspaceId, `/${path}`);
  // A keyword typed exactly puts its row above the documents and gives it Enter (quick-search's commandRank), so
  // a single word is a keyword only when it can mean nothing but that page. Words a document could be about are
  // phrases: still found as you type them, listed after the documents.
  actions.push({ id: "navigate.home", label: "Go to My Space home", group: "navigate", icon: "home", keywords: ["drafts", "favorites", "recent", "export", "browse documents"], surfaces: ["palette"], effect: { kind: "navigate", href: workspacePath(workspaceId, "/home") } });
  actions.push(go("navigate.inbox", "Go to Inbox", "inbox", page("inbox"), ["notifications", "comments and replies", "mentions and discussions", "unread replies"]));
  actions.push(go("navigate.updates", "Go to Updates", "updates", page("updates"), ["folder updates", "sync changes", "unread changes", "change feed"]));

  if (can.canSearch) actions.push({ id: "navigate.shares", label: "Manage shares", group: "navigate", icon: "share", keywords: ["sharing", "links", "revoke", "expired"], surfaces: ["palette"], effect: { kind: "navigate", href: workspacePath(workspaceId, "/shares") } });
  if (can.canSearch) actions.push(go("navigate.agents", "Go to Agents", "agent", page("agents"), ["bindings", "export token", "agent skills", "machine setup", "cli setup"]));
  if (can.canSearch) actions.push(go("navigate.tasks", "Go to Task results", "tasks", page("tasks"), ["tasks", "task exports", "agent results"]));
  if (can.canSearch) actions.push({ id: "navigate.agent-context", label: "Open Copy for Agent", group: "navigate", icon: "agent", keywords: ["agent", "context", "markdown"], surfaces: ["palette"], effect: { kind: "navigate", href: workspacePath(workspaceId, "/agent-context") } });
  // Reading Knowledge is what makes a graph of it available; no capability
  // beyond membership, so every member is offered it (graph spec §11).
  actions.push({
    id: "navigate.graph",
    label: "Open graph",
    group: "navigate",
    icon: "graph",
    keywords: ["links", "network", "map", "relationships", "backlinks", "connections"],
    surfaces: ["palette"],
    effect: { kind: "navigate", href: workspacePath(workspaceId, "/graph") },
  });
  if (can.canSearch) {
    actions.push({
      id: "navigate.search",
      label: "Open full search",
      group: "navigate",
      icon: "search",
      keywords: ["find", "query"],
      surfaces: ["palette"],
      effect: { kind: "navigate", href: workspacePath(workspaceId, "/search") },
    });
  }
  if (can.canInspectSources) {
    actions.push({
      id: "navigate.sources",
      label: "Go to Sources",
      group: "navigate",
      icon: "sources",
      keywords: ["folders", "sync", "imports"],
      surfaces: ["palette"],
      effect: { kind: "navigate", href: workspacePath(workspaceId, "/sources") },
    });
  }
  actions.push(go("navigate.insights", "Go to Insights", "insights", page("profile"), ["statistics", "stats", "reading activity", "my profile", "image storage", "unused images"]));
  // The guide is one address for everyone (`/help`), so every workspace offers it. No "import" keyword: that
  // word already means Sources and Import folder, and a third row would push Import folder down.
  actions.push(go("navigate.help", "Open user guide", "help", "/help", ["help", "user guide", "user manual", "help docs", "folder format", "format rules"]));
  // Last of the navigation, not first: the first row is what Enter does in an empty palette, and that has
  // always been where to go, never a change to the page.
  actions.push({
    id: "navigate.toggle-nav",
    label: "Toggle navigation",
    group: "navigate",
    icon: "sidebar",
    keywords: ["sidebar", "collapse", "expand", "hide", "show", "menu", "panel"],
    shortcut: NAV_TOGGLE_SHORTCUT,
    surfaces: ["palette"],
    effect: { kind: "toggle-nav" },
  });

  if (can.canWrite && confirmed) {
    // Reading a Hub document in a folder, the next one goes beside it; the label says so.
    const beside = target?.ownership === "HUB_MANAGED" && target.status === "ACTIVE" && target.sourceStatus === "ACTIVE" ? target.folder : null;
    actions.push({
      id: "create.document",
      // "Create", because the key is C. The noun is the one the rest of the
      // product uses (Move document, Archive document); where it goes, Notes,
      // is a keyword rather than the label.
      label: beside ? `Create document in “${beside.label}”` : "Create document",
      group: "create",
      icon: "create",
      keywords: ["create document", "new", "add", "note", "notes", "write"],
      surfaces: ["palette", "empty", "create"],
      effect: { kind: "navigate", href: `${workspacePath(workspaceId, "/knowledge/new")}${beside ? `?folder=${beside.id}` : ""}` },
      detail: "Write in the Hub. You can edit it any time.",
    });
    // The same gate as a document, for the same reason: it writes to the Notes source, which
    // is made on first use. Not on the empty state, which offers a place to start writing.
    actions.push({
      id: "create.folder",
      label: "Create folder",
      group: "create",
      icon: "new-folder",
      keywords: ["new", "add", "directory", "organize", "group", "notes"],
      surfaces: ["palette", "create"],
      effect: { kind: "create-folder", sourceId: null, parentId: null, parentLabel: null },
    });
  }
  if (can.canImport && confirmed) {
    actions.push({
      id: "create.import",
      label:
        context.onboarding
          ? "Import your first knowledge source"
          : "Import knowledge",
      group: "create",
      icon: "import",
      keywords: ["folder", "upload", "sync", "source"],
      surfaces: ["palette", "empty", "create"],
      effect: { kind: "navigate", href: workspacePath(workspaceId, "/sources/import") },
      detail: "Markdown files from your computer. Read-only here; import again to update them.",
    });
  }

  if (target) {
    if (can.canSearch && target.status === "ACTIVE" && target.sourceStatus === "ACTIVE" && target.revision === "CURRENT") actions.push({ id: "document.agent-context", label: "Copy for Agent", group: "document", icon: "agent", keywords: ["agent", "context", "markdown"], section: "export", surfaces: ["palette", "row"], effect: { kind: "navigate", href: workspacePath(workspaceId, `/agent-context?document=${target.documentId}`), reads: target.documentId } });
    actions.push({ id: "document.export", label: "Download Markdown", group: "document", icon: "open", keywords: ["export", "download", "markdown"], section: "export", surfaces: ["palette", "row"], effect: { kind: "download", href: `/api/documents/${target.documentId}/export`, documentId: target.documentId } });
    if (target.showsImages) actions.push({ id: "document.export-images", label: "Download with images", group: "document", icon: "open", keywords: ["export", "download", "markdown", "pictures", "zip", "offline"], section: "export", surfaces: ["palette", "row"], effect: { kind: "download", href: `/api/documents/${target.documentId}/export?images=1`, documentId: target.documentId } });
    const documentHref = documentViewPath({
      workspaceId,
      sourceId: target.sourceId,
      documentId: target.documentId,
      includeArchived: archived || target.status === "ARCHIVED" || target.sourceStatus === "ARCHIVED",
      revisionNo: target.revision === "HISTORICAL" ? target.revisionNo : undefined,
    });
    // A row's link used to answer right-click with the browser's own menu,
    // which offers these two. Replacing that menu took them away, so the
    // replacement has to give them back — a context menu that is poorer than
    // the one it displaced is a regression, however much it adds.
    actions.push(sidePeekAction(target));
    actions.push(openInNewTabAction(documentHref));
    actions.push(copyLinkAction(documentHref));
    // Share-link spec §10.1. Source ownership is deliberately not consulted:
    // sharing is reading, and SOURCE_MANAGED content is as readable as any
    // other. Only the My Space owner may share; the server refuses anyone else. A
    // historical revision is excluded because the link always shows the
    // current one, and offering it there would suggest otherwise.
    if (
      context.isPersonalOwner &&
      confirmed &&
      target.status === "ACTIVE" &&
      target.revision === "CURRENT"
    ) {
      actions.push({
        id: "document.share",
        label: "Share link…",
        group: "document",
        icon: "share",
        keywords: ["link", "share", "copy link", "public"],
        section: "keep",
        surfaces: ["palette", "row"],
        effect: {
          kind: "command",
          command: "document.open-share",
          documentId: target.documentId,
          sourceId: target.sourceId,
        },
      });
    }
    actions.push(favoriteAction(target, target.favorite));
    if (can.canWrite && confirmed && target.ownership === "HUB_MANAGED" && target.status === "ACTIVE" && target.sourceStatus === "ACTIVE" && target.revision === "CURRENT") {
      actions.push({
        id: "document.duplicate",
        label: "Duplicate document",
        group: "document",
        icon: "duplicate",
        keywords: ["copy", "clone", "another", "new"],
        section: "edit",
        surfaces: ["palette", "row"],
        effect: { kind: "command", command: "document.duplicate", documentId: target.documentId, sourceId: target.sourceId, label: target.label },
      });
    }
    actions.push({
      id: "document.focus-mode",
      label: "Toggle focus mode",
      group: "document",
      icon: "expand",
      keywords: ["focus mode", "distraction free", "專注模式"],
      shortcut: FOCUS_MODE_SHORTCUT,
      surfaces: ["palette"],
      effect: { kind: "command", command: "document.toggle-focus-mode", documentId: target.documentId, sourceId: target.sourceId },
    });
    actions.push({
      id: "document.details",
      label: "Open details",
      group: "document",
      icon: "details",
      keywords: ["inspector", "metadata", "revisions"],
      shortcut: "Meta+I Control+I",
      // Palette only: the inspector describes the document currently open, so
      // offering it on some other row would promise a panel that cannot show it.
      surfaces: ["palette"],
      effect: {
        kind: "command",
        command: "document.open-details",
        documentId: target.documentId,
        sourceId: target.sourceId,
      },
    });
    // Graph spec §11. Palette only, for the same reason as Open details: the
    // panel it opens describes the document currently open, so offering it on
    // some other row would promise a view that cannot show that row. Reading,
    // so it depends on neither capability nor ownership — and it is offered on
    // a historical revision too, whose own links the panel then shows.
    actions.push({
      id: "document.backlinks",
      label: "Show backlinks",
      group: "document",
      icon: "backlinks",
      keywords: ["links", "references", "linked", "mentions", "graph"],
      surfaces: ["palette"],
      effect: {
        kind: "command",
        command: "document.open-links",
        documentId: target.documentId,
        sourceId: target.sourceId,
      },
    });
    // The same three axes as Edit, plus the source's own state: a source that is archived refuses
    // every change to what is in it, and a move is one. Before Archive, which stays last.
    if (can.canWrite && confirmed && target.ownership === "HUB_MANAGED" && target.status === "ACTIVE" && target.sourceStatus === "ACTIVE") {
      actions.push({
        id: "document.move",
        label: "Move document…",
        group: "document",
        icon: "move",
        keywords: ["folder", "relocate", "put", "organize", "file"],
        section: "edit",
        surfaces: ["palette", "row"],
        effect: { kind: "move", sourceId: target.sourceId, label: target.label, node: { type: "document", documentId: target.documentId } },
      });
    }
    // Page lock design: whoever may edit may lock and unlock, on the same axes as Move, on the current revision
    // only. A lock guards against accidents; the server refuses the blocked writes whatever is shown here.
    if (target.locked !== undefined && can.canWrite && confirmed && target.ownership === "HUB_MANAGED" && target.status === "ACTIVE" && target.sourceStatus === "ACTIVE" && target.revision === "CURRENT") {
      actions.push(target.locked
        ? {
          id: "document.unlock",
          label: "Unlock page",
          group: "document",
          icon: "unlock",
          keywords: ["lock", "unlock", "edit", "editable", "protect", "freeze"],
          section: "edit",
          surfaces: ["palette", "row"],
          effect: { kind: "command", command: "document.unlock", documentId: target.documentId, sourceId: target.sourceId, label: target.label },
        }
        : {
          id: "document.lock",
          label: "Lock page",
          group: "document",
          icon: "lock",
          keywords: ["lock", "protect", "freeze", "read only", "readonly", "prevent edits"],
          section: "edit",
          surfaces: ["palette", "row"],
          effect: { kind: "command", command: "document.lock", documentId: target.documentId, sourceId: target.sourceId, label: target.label },
        });
    }
    // Last in the group, where a menu keeps what is hard to take back. This is not deleting: an
    // archived document keeps every revision and its place, and Restore puts it back (the
    // lifecycle is ACTIVE or ARCHIVED, and nothing else). All three axes, as Edit has them: the
    // caller, the ownership, the state. Restore is not offered inside an archived source, which
    // would refuse it: the source has to come back first.
    if (can.canWrite && confirmed && target.ownership === "HUB_MANAGED") {
      if (target.status === "ACTIVE") {
        actions.push({
          id: "document.archive",
          label: "Archive document",
          group: "document",
          icon: "archive",
          keywords: ["delete", "remove", "hide", "trash"],
          section: "remove",
          surfaces: ["palette", "row"],
          effect: { kind: "command", command: "document.archive", documentId: target.documentId, sourceId: target.sourceId, label: target.label },
        });
      } else if (target.sourceStatus === "ACTIVE") {
        actions.push({
          id: "document.restore",
          label: "Restore document",
          group: "document",
          icon: "restore",
          keywords: ["unarchive", "undo", "bring back"],
          section: "remove",
          surfaces: ["palette", "row"],
          effect: { kind: "command", command: "document.restore", documentId: target.documentId, sourceId: target.sourceId, label: target.label },
        });
      }
    }
  }

  // Folder share spec §8. Outside the writable block below, as document.share is outside the
  // document's: sharing is reading, so source ownership and canWrite are not consulted — only that
  // the caller owns the My Space the folder is in, and the folder's own state and its source's.
  if (folder && context.isPersonalOwner && confirmed && folder.status === "ACTIVE" && folder.sourceStatus === "ACTIVE") {
    actions.push({
      id: "folder.share",
      label: "Share link…",
      group: "folder",
      icon: "share",
      keywords: ["link", "share", "copy link", "public", folder.label],
      section: "keep",
      surfaces: ["row"],
      effect: { kind: "folder-command", command: "folder.share", nodeId: folder.nodeId, sourceId: folder.sourceId, label: folder.label },
    });
  }

  // Same gate as the folder's, one level up (source share spec): the owner, confirmed, on an active source.
  if (source && context.isPersonalOwner && confirmed && source.status === "ACTIVE") {
    actions.push({
      id: "source.share",
      label: "Share link…",
      group: "folder",
      icon: "share",
      keywords: ["link", "share", "copy link", "public", source.label],
      section: "keep",
      surfaces: ["row"],
      effect: { kind: "share-source", sourceId: source.sourceId, label: source.label },
    });
  }

  if (folder && can.canWrite && confirmed && folder.ownership === "HUB_MANAGED" && folder.sourceStatus === "ACTIVE") {
    const identity = { nodeId: folder.nodeId, sourceId: folder.sourceId, label: folder.label };
    if (folder.status === "ACTIVE") {
      actions.push({
        id: "folder.new-document",
        label: "Create document here",
        group: "folder",
        icon: "new-document",
        keywords: ["create", "add", "note", "write", folder.label],
        section: "edit",
        surfaces: ["row"],
        effect: { kind: "navigate", href: `${workspacePath(workspaceId, "/knowledge/new")}?folder=${folder.nodeId}` },
      });
      actions.push({
        id: "folder.new-folder",
        label: "Create folder here",
        group: "folder",
        icon: "new-folder",
        keywords: ["create", "add", "subfolder", "nest", folder.label],
        section: "edit",
        surfaces: ["row"],
        effect: { kind: "create-folder", sourceId: folder.sourceId, parentId: folder.nodeId, parentLabel: folder.label },
      });
      actions.push({
        id: "folder.rename",
        label: "Rename folder",
        group: "folder",
        icon: "rename",
        keywords: ["name", "title", folder.label],
        section: "edit",
        surfaces: ["row"],
        effect: { kind: "folder-command", command: "folder.rename", ...identity },
      });
      actions.push({
        id: "folder.move",
        label: "Move folder…",
        group: "folder",
        icon: "move",
        keywords: ["relocate", "put", "nest", "organize", folder.label],
        section: "edit",
        surfaces: ["row"],
        effect: { kind: "move", sourceId: folder.sourceId, label: folder.label, node: { type: "folder", nodeId: folder.nodeId } },
      });
      actions.push({
        id: "folder.archive",
        label: "Archive folder",
        group: "folder",
        icon: "archive",
        keywords: ["delete", "remove", "hide", folder.label],
        section: "remove",
        surfaces: ["row"],
        effect: { kind: "folder-command", command: "folder.archive", ...identity },
      });
    } else {
      actions.push({
        id: "folder.restore",
        label: "Restore folder",
        group: "folder",
        icon: "restore",
        keywords: ["unarchive", "undo", "bring back", folder.label],
        section: "remove",
        surfaces: ["row"],
        effect: { kind: "folder-command", command: "folder.restore", ...identity },
      });
    }
  }

  return actions;
}

/** The actions one surface may show, in registry order. */
export function actionsFor(surface: ActionSurface, context: ActionContext): readonly Action[] {
  return availableActions(context).filter((action) => action.surfaces.includes(surface));
}

/** The row menu's sections, in the order they are drawn: what changes nothing first, what is hardest to undo last. */
const rowSectionOrder: readonly ActionSection[] = ["open-in", "keep", "export", "edit", "remove"];

/**
 * A row's actions as the menu draws them: sections in a fixed order, each action keeping the order it
 * arrived in, and a section with nothing in it gone. A rule belongs between two of what this returns,
 * so one is never leading, trailing or doubled however little the caller may do.
 */
export function rowMenuSections(actions: readonly Action[]): readonly (readonly Action[])[] {
  // An action with no known section lands in "edit", in arrival order, rather than vanishing from the menu.
  const sectionOf = (action: Action): ActionSection => (action.section && rowSectionOrder.includes(action.section) ? action.section : "edit");
  return rowSectionOrder
    .map((section) => actions.filter((action) => sectionOf(action) === section))
    .filter((group) => group.length > 0);
}

/**
 * Palette matching. Label first, keywords second, both case-insensitively and
 * on substrings — someone typing "imp" is looking for Import, and someone
 * typing "new" is looking for a note they would not think to call "Add".
 */
export function matchActions(actions: readonly Action[], query: string): readonly Action[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return actions;
  return actions.filter(
    (action) =>
      action.label.toLowerCase().includes(needle) ||
      action.keywords.some((keyword) => keyword.toLowerCase().includes(needle)),
  );
}

export const actionGroupLabels: Record<ActionGroup, string> = {
  navigate: "Go to",
  create: "Create",
  document: "This document",
  folder: "This folder",
};

/** Registry order within a group is meaningful; group order is this. */
export const actionGroupOrder: readonly ActionGroup[] = ["document", "folder", "create", "navigate"];

export function groupActions(
  actions: readonly Action[],
): readonly { group: ActionGroup; label: string; actions: readonly Action[] }[] {
  return actionGroupOrder
    .map((group) => ({
      group,
      label: actionGroupLabels[group],
      actions: actions.filter((action) => action.group === group),
    }))
    .filter((section) => section.actions.length > 0);
}
