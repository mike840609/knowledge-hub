import { describe, expect, it } from "vitest";
import {
  NAV_TOGGLE_SHORTCUT,
  actionsFor,
  availableActions,
  groupActions,
  documentReadingActions,
  matchActions,
  rowMenuSections,
  type Action,
  type ActionContext,
  type ActionSurface,
  type ActionTarget,
  type FolderTarget,
} from "@/components/actions/action-registry";

const allCapabilities = {
  canWrite: true,
  canImport: true,
  canSearch: true,
  canInspectSources: true,
};

function context(overrides: Partial<ActionContext> = {}): ActionContext {
  return {
    workspaceId: "w1",
    isPersonalOwner: true,
    can: { ...allCapabilities },
    confirmed: true,
    ...overrides,
  };
}

function target(overrides: Partial<ActionTarget> = {}): ActionTarget {
  return {
    documentId: "d1",
    sourceId: "s1",
    label: "Onboarding",
    ownership: "HUB_MANAGED",
    status: "ACTIVE",
    sourceStatus: "ACTIVE",
    revision: "CURRENT",
    favorite: false,
    ...overrides,
  };
}

function folder(overrides: Partial<FolderTarget> = {}): FolderTarget {
  return {
    nodeId: "n1",
    sourceId: "s1",
    label: "Runbooks",
    ownership: "HUB_MANAGED",
    status: "ACTIVE",
    sourceStatus: "ACTIVE",
    ...overrides,
  };
}

const ids = (actions: readonly { id: string }[]) => actions.map((action) => action.id);

describe("action registry — the workspace capability axis", () => {
  it("offers only what the caller's capabilities allow", () => {
    const none = context({
      can: {
        canWrite: false,
        canImport: false,
        canSearch: false,
        canInspectSources: false,

      },
    });
    // Reading is what makes the graph available: membership, nothing more. Collapsing the navigation is not
    // an action on anything, and the user guide is one page for everyone, so both are there for everyone.
    expect(ids(availableActions(none))).toEqual(["navigate.home", "navigate.inbox", "navigate.updates", "navigate.graph", "navigate.insights", "navigate.help", "navigate.toggle-nav"]);
  });

  it("leaves the first row of the palette — what Enter does in an empty one — a place to go, not Toggle navigation", () => {
    expect(availableActions(context())[0].id).toBe("navigate.home");
    const navigate = availableActions(context()).filter((action) => action.group === "navigate");
    expect(navigate[navigate.length - 1].id).toBe("navigate.toggle-nav");
  });

  it("offers Toggle navigation to everyone, even while access is unconfirmed, in the palette only", () => {
    for (const confirmed of [true, false]) {
      const toggle = availableActions(context({ confirmed, can: { canWrite: false, canImport: false, canSearch: false, canInspectSources: false } }))
        .find((action) => action.id === "navigate.toggle-nav");
      expect(toggle).toMatchObject({ label: "Toggle navigation", group: "navigate", shortcut: NAV_TOGGLE_SHORTCUT, surfaces: ["palette"], effect: { kind: "toggle-nav" } });
    }
  });

  it("withholds everything that mutates while access is unconfirmed", () => {
    const unconfirmed = ids(availableActions(context({ confirmed: false, target: target() })));
    expect(unconfirmed).not.toContain("create.document");
    expect(unconfirmed).not.toContain("create.import");
    expect(unconfirmed).not.toContain("document.edit");
    // Reading and the client-local shortcuts are unaffected.
    expect(unconfirmed).toContain("navigate.search");
    expect(unconfirmed).toContain("document.favorite");
  });
});

describe("action registry — the source ownership axis", () => {
  it("does not offer Edit on source-managed content, however capable the caller", () => {
    const managed = availableActions(context({ target: target({ ownership: "SOURCE_MANAGED" }) }));
    expect(ids(managed)).not.toContain("document.edit");
    expect(ids(managed)).toContain("document.copy-link");
  });

  it("omits the redundant Edit action on directly editable content", () => {
    expect(ids(availableActions(context({ target: target() })))).not.toContain("document.edit");
  });
});

describe("action registry — the target state axis", () => {
  it("does not offer Edit on an archived document", () => {
    const archived = availableActions(context({ target: target({ status: "ARCHIVED" }) }));
    expect(ids(archived)).not.toContain("document.edit");
  });

  it("does not offer Edit while a historical revision is being read", () => {
    const historical = availableActions(context({ target: target({ revision: "HISTORICAL" }) }));
    expect(ids(historical)).not.toContain("document.edit");
  });

  it("labels the favorite action by what it would do, not by what is true", () => {
    const off = availableActions(context({ target: target({ favorite: false }) }));
    const on = availableActions(context({ target: target({ favorite: true }) }));
    expect(off.find((action) => action.id === "document.favorite")?.label).toBe("Add to favorites");
    expect(on.find((action) => action.id === "document.favorite")?.label).toBe("Remove from favorites");
  });
});

describe("action registry — surfaces", () => {
  it("keeps Open details out of row menus, because the inspector shows the open document", () => {
    const rows = ids(actionsFor("row", context({ target: target() })));
    expect(rows).not.toContain("document.details");
    expect(ids(actionsFor("palette", context({ target: target() })))).toContain("document.details");
  });

  it("gives the empty state the two things a reader can start with", () => {
    expect(ids(actionsFor("empty", context()))).toEqual(["create.document", "create.import"]);
  });

  it("says \"your first\" only where that is true: a personal workspace, at its empty state", () => {
    const onboarding = actionsFor("empty", context({ onboarding: true }));
    expect(onboarding.find((action) => action.id === "create.import")?.label).toBe(
      "Import your first knowledge source",
    );
    const palette = actionsFor("palette", context());
    expect(palette.find((action) => action.id === "create.import")?.label).toBe("Import knowledge");
  });

  it("offers no rows at all without a target", () => {
    expect(actionsFor("row", context())).toEqual([]);
  });
});

describe("action registry — what the browser's own menu used to offer", () => {
  it("gives a row back Open in new tab and Copy link", () => {
    const rows = ids(actionsFor("row", context({ target: target() })));
    expect(rows).toContain("document.open-new-tab");
    expect(rows).toContain("document.copy-link");
  });

  it("offers them on content the reader can only read, because both are reading", () => {
    const readOnly = target({ ownership: "SOURCE_MANAGED", status: "ARCHIVED", revision: "HISTORICAL" });
    const none = { canWrite: false, canImport: false, canSearch: true, canInspectSources: false };
    const rows = ids(actionsFor("row", context({ can: none, confirmed: false, target: readOnly })));
    expect(rows).toEqual(expect.arrayContaining(["document.open-new-tab", "document.copy-link"]));
  });

  it("puts Copy link in the palette too, where it copies the page being read", () => {
    const palette = ids(actionsFor("palette", context({ target: target() })));
    expect(palette).toContain("document.copy-link");
    // A new tab of the page you are already on is not something the palette needs.
    expect(palette).not.toContain("document.open-new-tab");
  });

  it("points both at the document itself, the place a click on the row goes", () => {
    const actions = availableActions(context({ includeArchived: true, target: target() }));
    const href = (id: string) => {
      const effect = actions.find((action) => action.id === id)?.effect;
      return effect && "href" in effect ? effect.href : undefined;
    };
    expect(href("document.open-new-tab")).toBe("/w/w1/knowledge/s1/d1?includeArchived=true");
    expect(href("document.copy-link")).toBe("/w/w1/knowledge/s1/d1?includeArchived=true");
  });
});

describe("action registry — hrefs", () => {
  it.each<[Partial<ActionTarget>, string]>([
    [{ status: "ARCHIVED" }, "?includeArchived=true"],
    [{ sourceStatus: "ARCHIVED" }, "?includeArchived=true"],
    [{ revision: "HISTORICAL", revisionNo: 7 }, "?revision=7"],
    [{ status: "ARCHIVED", revision: "HISTORICAL", revisionNo: 3 }, "?includeArchived=true&revision=3"],
    [{ revision: "CURRENT", revisionNo: 6 }, ""],
  ])("copies the displayed document view for %j even outside the archived sidebar", (view, suffix) => {
    const actions = availableActions(context({ target: target(view) }));
    for (const id of ["document.copy-link", "document.open-new-tab"]) {
      expect(actions.find(action => action.id === id)?.effect).toMatchObject({ href: "/w/w1/knowledge/s1/d1" + suffix });
    }
  });

  it("keeps an archived view archived when it links onwards", () => {
    const archived = availableActions(context({ includeArchived: true, target: target() }));
    const open = archived.find((action) => action.id === "document.open-new-tab");
    expect(open?.effect).toEqual({
      kind: "open-new-tab",
      href: "/w/w1/knowledge/s1/d1?includeArchived=true",
    });
  });

  it("does not offer a separate edit route in an archived view", () => {
    const archived = availableActions(context({ includeArchived: true, target: target() }));
    const edit = archived.find((action) => action.label === "Edit document");
    expect(edit).toBeUndefined();
  });
});

describe("action registry — palette matching", () => {
  const actions = actionsFor("palette", context({ target: target() }));

  it("matches a label", () => {
    expect(ids(matchActions(actions, "settings"))).toEqual([]);
  });

  it("matches a keyword the label never says", () => {
    expect(ids(matchActions(actions, "new"))).toContain("create.document");
  });

  it("finds Toggle navigation by what people call it", () => {
    for (const word of ["sidebar", "collapse", "toggle nav"]) expect(ids(matchActions(actions, word)), word).toContain("navigate.toggle-nav");
  });

  it("returns everything for an empty query", () => {
    expect(matchActions(actions, "   ")).toHaveLength(actions.length);
  });

  it("groups what it matched, dropping the groups that matched nothing", () => {
    expect(matchActions(actions, "onboarding")).toEqual([]);
    const sections = groupActions(matchActions(actions, "copy link"));
    expect(sections.map((section) => section.group)).toEqual(["document"]);
  });

  it("matches across groups where a word honestly belongs to both", () => {
    // "Import knowledge" creates one; Sources is where imports are managed.
    expect(ids(matchActions(actions, "import"))).toEqual(["navigate.sources", "create.import"]);
  });
});

describe("action registry — document.share (share-link spec §10.1)", () => {
  const shareOffered = (overrides: Partial<ActionContext>) =>
    ids(availableActions(context({ target: target(), ...overrides }))).includes("document.share");

  it("is offered on an active, current document in My Space, in the row menu and the palette", () => {
    const share = availableActions(context({ target: target() })).find((action) => action.id === "document.share");
    expect(share?.label).toBe("Share link…");
    expect(share?.surfaces).toEqual(["palette", "row"]);
    expect(share?.effect).toEqual({ kind: "command", command: "document.open-share", documentId: "d1", sourceId: "s1" });
  });

  it("is offered on SOURCE_MANAGED content: ownership decides writing, not sharing", () => {
    expect(shareOffered({ target: target({ ownership: "SOURCE_MANAGED" }) })).toBe(true);
  });

  it("does not depend on the write capability", () => {
    expect(shareOffered({ can: { ...allCapabilities, canWrite: false } })).toBe(true);
  });

  it.each([
    ["a My Space member who does not own it", { isPersonalOwner: false }],
    ["an unconfirmed access check", { confirmed: false }],
    ["an archived document", { target: target({ status: "ARCHIVED" }) }],
    ["a historical revision", { target: target({ revision: "HISTORICAL" }) }],
  ] as const)("is not offered on %s", (_, overrides) => {
    expect(shareOffered(overrides as Partial<ActionContext>)).toBe(false);
  });
});

describe("action registry — shortcuts", () => {
  const byId = (id: string, ctx: ActionContext) =>
    availableActions(ctx).find((action) => action.id === id);

  it("leaves C and E unbound", () => {
    expect(byId("create.document", context())?.shortcut).toBeUndefined();
    expect(availableActions(context({ target: target() })).some(action => action.shortcut === "E")).toBe(false);
  });

  it("offers no E wherever editing is not offered", () => {
    const withE = (t: ActionTarget) =>
      availableActions(context({ target: t })).filter((action) => action.shortcut === "E");
    expect(withE(target({ ownership: "SOURCE_MANAGED" }))).toEqual([]);
    expect(withE(target({ status: "ARCHIVED" }))).toEqual([]);
    expect(withE(target({ revision: "HISTORICAL" }))).toEqual([]);
  });

  it("gives no two actions the same shortcut", () => {
    const shortcuts = availableActions(context({ target: target() }))
      .map((action) => action.shortcut)
      .filter((shortcut): shortcut is string => Boolean(shortcut));
    expect(new Set(shortcuts).size).toBe(shortcuts.length);
  });

  const shortcutsOn = (surface: ActionSurface, ctx: ActionContext) =>
    actionsFor(surface, ctx)
      .map((action) => action.shortcut)
      .filter((shortcut): shortcut is string => Boolean(shortcut));

  it("leaves document and folder rows without action shortcuts", () => {
    expect(shortcutsOn("row", context({ target: target() })).sort()).toEqual([]);
    expect(shortcutsOn("row", context({ folder: folder() })).sort()).toEqual([]);
  });

  it("gives no two actions on one surface the same key (C means two things, on two kinds of target)", () => {
    for (const [surface, ctx] of [
      ["row", context({ target: target() })],
      ["row", context({ folder: folder() })],
      ["palette", context({ target: target() })],
    ] as const) {
      const keys = shortcutsOn(surface, ctx);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("offers page and folder actions without single-character shortcuts", () => {
    const actions = availableActions(context({ target: target(), folder: folder() }));
    expect(actions.filter(action => action.shortcut?.length === 1)).toEqual([]);
    expect(ids(actions)).toEqual(expect.arrayContaining(["create.document", "document.favorite", "document.move", "folder.rename", "folder.move"]));
  });
});

describe("action registry — document.backlinks (graph spec §11)", () => {
  it("is offered in the palette for the open document, and never on a row", () => {
    const available = availableActions(context({ target: target() }));
    expect(ids(available)).toContain("document.backlinks");
    expect(ids(actionsFor("palette", context({ target: target() })))).toContain("document.backlinks");
    // The panel it opens describes the document that is open, so a row for some other document cannot offer it.
    expect(ids(actionsFor("row", context({ target: target() })))).not.toContain("document.backlinks");
  });

  it("is reading, so it depends on neither capability nor ownership nor lifecycle", () => {
    const readOnly = context({
      can: { canWrite: false, canImport: false, canSearch: false, canInspectSources: false },
      confirmed: false,
      target: target({ ownership: "SOURCE_MANAGED", status: "ARCHIVED", revision: "HISTORICAL" }),
    });
    expect(ids(availableActions(readOnly))).toContain("document.backlinks");
  });

  it("is not offered when there is no document to describe", () => {
    expect(ids(availableActions(context()))).not.toContain("document.backlinks");
  });

  it("asks the pane for the Links tab rather than navigating", () => {
    const action = availableActions(context({ target: target() })).find((candidate) => candidate.id === "document.backlinks");
    expect(action?.effect).toEqual({ kind: "command", command: "document.open-links", documentId: "d1", sourceId: "s1" });
  });

  it("is found by the words a reader would use", () => {
    const palette = actionsFor("palette", context({ target: target() }));
    for (const word of ["backlinks", "links", "references", "mentions"]) {
      expect(ids(matchActions(palette, word)), word).toContain("document.backlinks");
    }
  });
});

/** Every combination of the axes, so no cell of the matrix is one nobody thought of. */
function combinations<T extends Record<string, readonly unknown[]>>(axes: T): { [K in keyof T]: T[K][number] }[] {
  let rows: Record<string, unknown>[] = [{}];
  for (const [name, values] of Object.entries(axes)) rows = rows.flatMap((row) => values.map((value) => ({ ...row, [name]: value })));
  return rows as { [K in keyof T]: T[K][number] }[];
}

const FOLDER_ACTIONS = ["folder.new-document", "folder.new-folder", "folder.rename", "folder.move", "folder.archive", "folder.restore"];
const LIFECYCLE_ACTIONS = ["document.move", "document.archive", "document.restore", ...FOLDER_ACTIONS];

describe("action registry — archiving a document (daily-driver spec §7.2)", () => {
  // Expected values are written out here from the spec's three axes, not read back from the registry.
  const cells = combinations({
    canWrite: [true, false],
    confirmed: [true, false],
    ownership: ["HUB_MANAGED", "SOURCE_MANAGED"],
    status: ["ACTIVE", "ARCHIVED"],
    sourceStatus: ["ACTIVE", "ARCHIVED"],
  } as const);

  it.each(cells)("canWrite=$canWrite confirmed=$confirmed $ownership document $status in a $sourceStatus source", (cell) => {
    const offered = ids(
      availableActions(
        context({
          can: { ...allCapabilities, canWrite: cell.canWrite },
          confirmed: cell.confirmed,
          target: target({ ownership: cell.ownership, status: cell.status, sourceStatus: cell.sourceStatus }),
        }),
      ),
    ).filter((id) => id === "document.archive" || id === "document.restore");
    const mayWrite = cell.canWrite && cell.confirmed && cell.ownership === "HUB_MANAGED";
    const expected = !mayWrite ? [] : cell.status === "ACTIVE" ? ["document.archive"] : cell.sourceStatus === "ACTIVE" ? ["document.restore"] : [];
    expect(offered).toEqual(expected);
  });

  it("offers Restore, not Archive, on a document that is archived on its own in a live source", () => {
    const offered = ids(availableActions(context({ target: target({ status: "ARCHIVED", sourceStatus: "ACTIVE" }) })));
    expect(offered).toContain("document.restore");
    expect(offered).not.toContain("document.archive");
  });

  it("offers neither in an archived source, which would refuse Restore: the source has to come back first", () => {
    const offered = ids(availableActions(context({ target: target({ status: "ARCHIVED", sourceStatus: "ARCHIVED" }) })));
    expect(offered).not.toContain("document.archive");
    expect(offered).not.toContain("document.restore");
  });

  it("puts it last in a row menu, where a menu keeps what is hard to take back", () => {
    const row = ids(actionsFor("row", context({ target: target() })));
    expect(row.at(-1)).toBe("document.archive");
    expect(row).not.toContain("document.edit");
  });

  it("offers it in the palette for the document being read", () => {
    expect(ids(actionsFor("palette", context({ target: target() })))).toContain("document.archive");
    expect(ids(actionsFor("palette", context({ target: target({ status: "ARCHIVED" }) })))).toContain("document.restore");
  });

  it("is a command for the runner, carrying which document and which source", () => {
    const archive = availableActions(context({ target: target() })).find((action) => action.id === "document.archive");
    expect(archive?.effect).toEqual({ kind: "command", command: "document.archive", documentId: "d1", sourceId: "s1", label: "Onboarding" });
    const restore = availableActions(context({ target: target({ status: "ARCHIVED" }) })).find((action) => action.id === "document.restore");
    expect(restore?.effect).toEqual({ kind: "command", command: "document.restore", documentId: "d1", sourceId: "s1", label: "Onboarding" });
  });

  it("is found by the words a reader would use for it, none of which is what it does", () => {
    const actions = availableActions(context({ target: target() }));
    for (const word of ["delete", "remove", "archive"]) expect(ids(matchActions(actions, word))).toContain("document.archive");
  });

  it("is not on offer where there is no document", () => {
    expect(ids(availableActions(context()))).not.toContain("document.archive");
  });
});

describe("action registry — duplicating a document", () => {
  const cells = combinations({
    canWrite: [true, false],
    confirmed: [true, false],
    ownership: ["HUB_MANAGED", "SOURCE_MANAGED"],
    status: ["ACTIVE", "ARCHIVED"],
    sourceStatus: ["ACTIVE", "ARCHIVED"],
  } as const);

  it.each(cells)("canWrite=$canWrite confirmed=$confirmed $ownership document $status in a $sourceStatus source", (cell) => {
    const offered = ids(
      availableActions(
        context({
          can: { ...allCapabilities, canWrite: cell.canWrite },
          confirmed: cell.confirmed,
          target: target({ ownership: cell.ownership, status: cell.status, sourceStatus: cell.sourceStatus }),
        }),
      ),
    ).filter((id) => id === "document.duplicate");
    const expected = cell.canWrite && cell.confirmed && cell.ownership === "HUB_MANAGED" && cell.status === "ACTIVE" && cell.sourceStatus === "ACTIVE" ? ["document.duplicate"] : [];
    expect(offered).toEqual(expected);
  });

  it("is on a row and in the palette, and names the document it copies", () => {
    expect(ids(actionsFor("row", context({ target: target() })))).toContain("document.duplicate");
    expect(ids(actionsFor("palette", context({ target: target() })))).toContain("document.duplicate");
    const duplicate = availableActions(context({ target: target() })).find((action) => action.id === "document.duplicate");
    expect(duplicate?.effect).toEqual({
      kind: "command",
      command: "document.duplicate",
      documentId: "d1",
      sourceId: "s1",
      label: "Onboarding",
    });
  });

  it("is found by the words a reader would use for it", () => {
    const actions = availableActions(context({ target: target() }));
    for (const word of ["copy", "clone", "duplicate"]) expect(ids(matchActions(actions, word))).toContain("document.duplicate");
  });

  it("is not offered on a historical revision: it would copy a snapshot as if it were current", () => {
    expect(ids(availableActions(context({ target: target({ revision: "HISTORICAL" }) })))).not.toContain("document.duplicate");
  });
});

describe("action registry — moving a document (daily-driver spec §7.2)", () => {
  const cells = combinations({
    canWrite: [true, false],
    confirmed: [true, false],
    ownership: ["HUB_MANAGED", "SOURCE_MANAGED"],
    status: ["ACTIVE", "ARCHIVED"],
    sourceStatus: ["ACTIVE", "ARCHIVED"],
  } as const);

  it.each(cells)("canWrite=$canWrite confirmed=$confirmed $ownership document $status in a $sourceStatus source", (cell) => {
    const offered = ids(
      availableActions(
        context({
          can: { ...allCapabilities, canWrite: cell.canWrite },
          confirmed: cell.confirmed,
          target: target({ ownership: cell.ownership, status: cell.status, sourceStatus: cell.sourceStatus }),
        }),
      ),
    ).filter((id) => id === "document.move");
    // Written out from the axes: the caller may write, the source is the Hub's, and both the document and its source are live.
    const expected = cell.canWrite && cell.confirmed && cell.ownership === "HUB_MANAGED" && cell.status === "ACTIVE" && cell.sourceStatus === "ACTIVE" ? ["document.move"] : [];
    expect(offered).toEqual(expected);
  });

  it("is on a row and in the palette, where the palette's document is the one being read", () => {
    expect(ids(actionsFor("row", context({ target: target() })))).toContain("document.move");
    expect(ids(actionsFor("palette", context({ target: target() })))).toContain("document.move");
  });

  it("goes just before Archive, which stays last", () => {
    const row = ids(actionsFor("row", context({ target: target() })));
    expect(row.slice(-2)).toEqual(["document.move", "document.archive"]);
  });

  it("names the document and its source for the dialog that asks where", () => {
    const move = availableActions(context({ target: target() })).find((action) => action.id === "document.move");
    expect(move?.label).toBe("Move document…");
    expect(move?.effect).toEqual({ kind: "move", sourceId: "s1", label: "Onboarding", node: { type: "document", documentId: "d1" } });
  });

  it("is found by the words a reader would use for it", () => {
    const actions = availableActions(context({ target: target() }));
    for (const word of ["move", "folder", "relocate"]) expect(ids(matchActions(actions, word))).toContain("document.move");
  });

  it("is not on offer where there is no document", () => {
    expect(ids(availableActions(context()))).not.toContain("document.move");
  });
});

describe("action registry — folder.share (folder share spec §8)", () => {
  const cells = combinations({
    canWrite: [true, false],
    ownership: ["HUB_MANAGED", "SOURCE_MANAGED"],
    status: ["ACTIVE", "ARCHIVED"],
    sourceStatus: ["ACTIVE", "ARCHIVED"],
    confirmed: [true, false],
    isPersonalOwner: [true, false],
  } as const);
  const shareOffered = (ctx: ActionContext) => ids(availableActions(ctx)).includes("folder.share");

  // Sharing is reading: neither capability nor source ownership is a rule, only where the folder is and its state.
  it.each(cells)("canWrite=$canWrite $ownership folder $status in a $sourceStatus source, confirmed=$confirmed, owner=$isPersonalOwner", (cell) => {
    const offered = shareOffered(context({
      isPersonalOwner: cell.isPersonalOwner,
      can: { ...allCapabilities, canWrite: cell.canWrite },
      confirmed: cell.confirmed,
      folder: folder({ ownership: cell.ownership, status: cell.status, sourceStatus: cell.sourceStatus }),
    }));
    expect(offered).toBe(cell.isPersonalOwner && cell.confirmed && cell.status === "ACTIVE" && cell.sourceStatus === "ACTIVE");
  });

  it("is not offered to a member who does not own this My Space", () => {
    expect(shareOffered(context({ isPersonalOwner: false, folder: folder() }))).toBe(false);
  });

  it("is labelled Share link… and asks the share dialog for the folder, on the row menu only", () => {
    const share = availableActions(context({ folder: folder() })).find((action) => action.id === "folder.share");
    expect(share).toMatchObject({ label: "Share link…", group: "folder", icon: "share", surfaces: ["row"], section: "keep" });
    expect(share?.effect).toEqual({ kind: "folder-command", command: "folder.share", nodeId: "n1", sourceId: "s1", label: "Runbooks" });
  });

  it("is the only folder action a read-only source's folder is offered", () => {
    const readOnly = context({ can: { ...allCapabilities, canWrite: false }, folder: folder({ ownership: "SOURCE_MANAGED" }) });
    expect(ids(availableActions(readOnly)).filter((id) => id.startsWith("folder."))).toEqual(["folder.share"]);
  });

  it("is not on offer where there is no folder", () => {
    expect(shareOffered(context({ target: target() }))).toBe(false);
  });
});

describe("action registry — a folder's actions (daily-driver spec §7.2)", () => {
  const cells = combinations({
    canWrite: [true, false],
    confirmed: [true, false],
    ownership: ["HUB_MANAGED", "SOURCE_MANAGED"],
    status: ["ACTIVE", "ARCHIVED"],
    sourceStatus: ["ACTIVE", "ARCHIVED"],
  } as const);

  it.each(cells)("canWrite=$canWrite confirmed=$confirmed $ownership folder $status in a $sourceStatus source", (cell) => {
    const offered = ids(
      availableActions(
        context({
          can: { ...allCapabilities, canWrite: cell.canWrite },
          confirmed: cell.confirmed,
          folder: folder({ ownership: cell.ownership, status: cell.status, sourceStatus: cell.sourceStatus }),
        }),
      ),
    ).filter((id) => FOLDER_ACTIONS.includes(id));
    const mayWrite = cell.canWrite && cell.confirmed && cell.ownership === "HUB_MANAGED" && cell.sourceStatus === "ACTIVE";
    const expected = !mayWrite ? [] : cell.status === "ACTIVE" ? ["folder.new-document", "folder.new-folder", "folder.rename", "folder.move", "folder.archive"] : ["folder.restore"];
    expect(offered).toEqual(expected);
  });

  it("offers nothing to do to a folder that is not the row's own: without a folder there are no folder actions", () => {
    expect(ids(availableActions(context({ target: target() }))).filter((id) => FOLDER_ACTIONS.includes(id))).toEqual([]);
  });

  it("is row-only: the palette describes the document being read, and has no folder to point at", () => {
    const withFolder = context({ folder: folder(), isPersonalOwner: false });
    expect(ids(actionsFor("palette", withFolder)).filter((id) => FOLDER_ACTIONS.includes(id))).toEqual([]);
    expect(ids(actionsFor("empty", withFolder)).filter((id) => FOLDER_ACTIONS.includes(id))).toEqual([]);
    expect(ids(actionsFor("row", withFolder))).toEqual(["folder.new-document", "folder.new-folder", "folder.rename", "folder.move", "folder.archive"]);
  });

  it("names its targets: New document goes to the new-document page with the folder, the rest carry the folder's identity", () => {
    const byId = Object.fromEntries(availableActions(context({ folder: folder() })).map((action) => [action.id, action.effect]));
    expect(byId["folder.new-document"]).toEqual({ kind: "navigate", href: "/w/w1/knowledge/new?folder=n1" });
    expect(byId["folder.new-folder"]).toEqual({ kind: "create-folder", sourceId: "s1", parentId: "n1", parentLabel: "Runbooks" });
    expect(byId["folder.rename"]).toEqual({ kind: "folder-command", command: "folder.rename", nodeId: "n1", sourceId: "s1", label: "Runbooks" });
    expect(byId["folder.move"]).toEqual({ kind: "move", sourceId: "s1", label: "Runbooks", node: { type: "folder", nodeId: "n1" } });
    expect(byId["folder.archive"]).toEqual({ kind: "folder-command", command: "folder.archive", nodeId: "n1", sourceId: "s1", label: "Runbooks" });
    const restore = availableActions(context({ folder: folder({ status: "ARCHIVED" }) })).find((action) => action.id === "folder.restore");
    expect(restore?.effect).toEqual({ kind: "folder-command", command: "folder.restore", nodeId: "n1", sourceId: "s1", label: "Runbooks" });
  });

  it("does not carry the archived view into the new-document link: a new document is not archived", () => {
    const action = availableActions(context({ includeArchived: true, folder: folder() })).find((candidate) => candidate.id === "folder.new-document");
    expect(action?.effect).toEqual({ kind: "navigate", href: "/w/w1/knowledge/new?folder=n1" });
  });

  it("groups them apart from the document's, with a label of their own", () => {
    const sections = groupActions(actionsFor("row", context({ target: target(), folder: folder() })));
    expect(sections.map((section) => section.label)).toEqual(["This document", "This folder"]);
  });
});

describe("action registry — Create document from a document being read", () => {
  const create = (overrides: Partial<ActionContext>) => availableActions(context(overrides)).find((action) => action.id === "create.document")!;
  const inFolder = { id: "11111111-1111-4111-8111-111111111111", label: "Reports" };

  it("creates in the folder of the Hub document being read, and says so", () => {
    const action = create({ target: { ...target(), folder: inFolder } });
    expect(action.label).toBe("Create document in “Reports”");
    expect(action.effect).toMatchObject({ kind: "navigate", href: expect.stringMatching(/\/new\?folder=11111111-1111-4111-8111-111111111111$/) });
    expect(ids(matchActions([action], "create document"))).toEqual(["create.document"]);
  });

  it("goes to Notes from the top level, a synced document or an archived one", () => {
    for (const from of [target(), { ...target({ ownership: "SOURCE_MANAGED" }), folder: inFolder }, { ...target({ status: "ARCHIVED" }), folder: inFolder }]) {
      const action = create({ target: from });
      expect(action.label).toBe("Create document");
      expect(action.effect).toMatchObject({ href: expect.not.stringContaining("folder=") });
    }
  });
});

describe("action registry — Create folder", () => {
  it("is offered where Create document is, and not to someone who cannot write", () => {
    expect(ids(availableActions(context()))).toContain("create.folder");
    expect(ids(availableActions(context({ can: { ...allCapabilities, canWrite: false } })))).not.toContain("create.folder");
    expect(ids(availableActions(context({ confirmed: false })))).not.toContain("create.folder");
  });

  it("makes a folder at the top of the Notes source", () => {
    const action = availableActions(context()).find((candidate) => candidate.id === "create.folder");
    expect(action?.effect).toEqual({ kind: "create-folder", sourceId: null, parentId: null, parentLabel: null });
  });

  it("is in the palette and in the sidebar's create menu, not on the empty state and not on a row", () => {
    const surfacesOf = (id: string): ActionSurface[] => (availableActions(context()).find((candidate) => candidate.id === id)?.surfaces ?? []) as ActionSurface[];
    expect(surfacesOf("create.folder")).toEqual(["palette", "create"]);
    expect(surfacesOf("create.document")).toEqual(["palette", "empty", "create"]);
    // The sidebar's Import button reads `create`, so importing stays one click away once there are documents.
    expect(surfacesOf("create.import")).toEqual(["palette", "empty", "create"]);
  });

  it("says what each way of starting leads to: an import stays read-only, a written document editable", () => {
    const detailOf = (id: string) => availableActions(context()).find((candidate) => candidate.id === id)?.detail;
    expect(detailOf("create.import")).toMatch(/read-only/i);
    expect(detailOf("create.document")).toMatch(/edit/i);
  });

  it("is found by 'new', like Create document", () => {
    expect(ids(matchActions(availableActions(context()), "new"))).toEqual(expect.arrayContaining(["create.document", "create.folder"]));
  });
});

describe("action registry — SOURCE_MANAGED content is read-only in the Hub, on every surface", () => {
  const surfaces: ActionSurface[] = ["palette", "row", "empty", "create"];
  it.each(surfaces)("offers no archive, restore or folder action on %s", (surface) => {
    for (const status of ["ACTIVE", "ARCHIVED"] as const) {
      const offered = ids(
        actionsFor(surface, context({ target: target({ ownership: "SOURCE_MANAGED", status }), folder: folder({ ownership: "SOURCE_MANAGED", status }) })),
      );
      expect(offered.filter((id) => LIFECYCLE_ACTIONS.includes(id))).toEqual([]);
    }
  });
});

describe("action registry — Open document is not a row action (the row itself opens the document)", () => {
  it("is offered on no surface, for a document in any state", () => {
    const states = [target(), target({ ownership: "SOURCE_MANAGED" }), target({ status: "ARCHIVED" }), target({ revision: "HISTORICAL" })];
    for (const state of states) {
      const all = availableActions(context({ target: state }));
      expect(all.map((action) => action.label)).not.toContain("Open document");
      expect(ids(all)).not.toContain("document.open");
    }
  });
});

describe("action registry — the row menu's sections (frontend-design-language §10)", () => {
  const sectionsOf = (ctx: ActionContext) => rowMenuSections(actionsFor("row", ctx)).map(ids);

  const readOnlyCaller = { ...allCapabilities, canWrite: false };
  const rowContexts = [
    context({ target: target() }),
    context({ target: target({ ownership: "SOURCE_MANAGED" }) }),
    context({ target: target({ status: "ARCHIVED" }) }),
    context({ target: target({ status: "ARCHIVED", sourceStatus: "ARCHIVED" }) }),
    context({ target: target({ revision: "HISTORICAL" }) }),
    context({ can: readOnlyCaller, target: target() }),
    context({ folder: folder() }),
    context({ folder: folder({ status: "ARCHIVED" }) }),
  ];

  it("gives every row action a section, in a document's every state and in a folder's", () => {
    for (const ctx of rowContexts) {
      const rows = actionsFor("row", ctx);
      expect(rows.length).toBeGreaterThan(0);
      for (const action of rows) expect(action.section, action.id).toBeDefined();
    }
  });

  it("puts the actions in the sections the design names", () => {
    const sectionById = Object.fromEntries(
      [...availableActions(context({ target: target(), folder: folder() })), ...availableActions(context({ target: target({ status: "ARCHIVED" }), folder: folder({ status: "ARCHIVED" }) })), ...availableActions(context({ source: { sourceId: "s1", label: "Notes", status: "ACTIVE" } }))]
        .filter((action) => action.surfaces.includes("row"))
        .map((action) => [action.id, action.section]),
    );
    expect(sectionById).toEqual({
      "document.open-side-peek": "open-in",
      "document.open-new-tab": "open-in",
      "document.copy-link": "keep",
      "document.share": "keep",
      "document.favorite": "keep",
      "document.duplicate": "edit",
      "document.move": "edit",
      "folder.share": "keep",
      "source.share": "keep",
      "folder.new-document": "edit",
      "folder.new-folder": "edit",
      "folder.rename": "edit",
      "folder.move": "edit",
      "document.agent-context": "export",
      "document.export": "export",
      "document.archive": "remove",
      "document.restore": "remove",
      "folder.archive": "remove",
      "folder.restore": "remove",
    });
  });

  it("groups an editable document: open in, keep, export, change, remove, each in its own order", () => {
    expect(sectionsOf(context({ target: target() }))).toEqual([
      ["document.open-side-peek", "document.open-new-tab"],
      ["document.copy-link", "document.share", "document.favorite"],
      ["document.agent-context", "document.export"],
      ["document.duplicate", "document.move"],
      ["document.archive"],
    ]);
  });

  it("offers a download with images after the one without, where the surface knows that the document shows some", () => {
    for (const shown of [target({ showsImages: true }), target({ showsImages: true, ownership: "SOURCE_MANAGED", status: "ARCHIVED" })]) {
      const exports = sectionsOf(context({ target: shown })).find((ids) => ids.includes("document.export"))!;
      expect(exports.slice(-2)).toEqual(["document.export", "document.export-images"]);
    }
    const offered = (surface: "palette" | "row", showsImages?: boolean) =>
      actionsFor(surface, context({ target: target({ showsImages }) })).find(({ id }) => id === "document.export-images");
    for (const surface of ["palette", "row"] as const) {
      expect(offered(surface, true)).toMatchObject({ label: "Download with images", effect: { kind: "download", href: `/api/documents/${target().documentId}/export?images=1`, documentId: target().documentId } });
      for (const showsImages of [false, undefined]) expect(offered(surface, showsImages)).toBeUndefined();
    }
  });

  it("puts Lock with the other changes, after export and before Archive", () => {
    const sections = sectionsOf(context({ target: target({ locked: false }) }));
    expect(sections[3]).toEqual(["document.duplicate", "document.move", "document.lock"]);
    expect(sections.at(-1)).toEqual(["document.archive"]);
  });

  it("leaves out Copy for Agent where it is not offered, without leaving a hole", () => {
    expect(sectionsOf(context({ isPersonalOwner: false, can: { ...allCapabilities, canSearch: false }, target: target() }))).toEqual([
      ["document.open-side-peek", "document.open-new-tab"],
      ["document.copy-link", "document.favorite"],
      ["document.export"],
      ["document.duplicate", "document.move"],
      ["document.archive"],
    ]);
  });

  it("has no change or remove section for a read-only (source-managed) document, and no empty section", () => {
    const sections = sectionsOf(context({ target: target({ ownership: "SOURCE_MANAGED" }) }));
    expect(sections).toEqual([
      ["document.open-side-peek", "document.open-new-tab"],
      ["document.copy-link", "document.share", "document.favorite"],
      ["document.agent-context", "document.export"],
    ]);
    expect(sections.every((section) => section.length > 0)).toBe(true);
  });

  it("drops every section a caller who cannot write may not use, down to the one that is left", () => {
    const none = { canWrite: false, canImport: false, canSearch: false, canInspectSources: false };
    expect(sectionsOf(context({ can: none, confirmed: false, target: target({ status: "ARCHIVED", revision: "HISTORICAL" }) }))).toEqual([
      ["document.open-side-peek", "document.open-new-tab"],
      ["document.copy-link", "document.favorite"],
      ["document.export"],
    ]);
  });

  it("puts Restore alone at the end for an archived document", () => {
    expect(sectionsOf(context({ target: target({ status: "ARCHIVED" }) }))).toEqual([
      ["document.open-side-peek", "document.open-new-tab"],
      ["document.copy-link", "document.favorite"],
      ["document.export"],
      ["document.restore"],
    ]);
  });

  it("groups a folder: what to make or change, then Archive alone", () => {
    expect(sectionsOf(context({ isPersonalOwner: false, folder: folder() }))).toEqual([
      ["folder.new-document", "folder.new-folder", "folder.rename", "folder.move"],
      ["folder.archive"],
    ]);
  });

  it("puts a My Space folder's Share link apart from what changes the folder, as a document's is", () => {
    expect(sectionsOf(context({ folder: folder() }))).toEqual([
      ["folder.share"],
      ["folder.new-document", "folder.new-folder", "folder.rename", "folder.move"],
      ["folder.archive"],
    ]);
  });

  it("gives an archived folder Restore and nothing else", () => {
    expect(sectionsOf(context({ folder: folder({ status: "ARCHIVED" }) }))).toEqual([["folder.restore"]]);
  });

  it("loses no action: what goes in comes out, in every context", () => {
    for (const ctx of rowContexts) {
      const rows = actionsFor("row", ctx);
      expect(rowMenuSections(rows).flat()).toHaveLength(rows.length);
    }
  });

  it("keeps an action that has no section, in the edit section, rather than dropping it", () => {
    const rows = actionsFor("row", context({ target: target() }));
    const unsectioned = { ...rows[0], id: "document.details", section: undefined } as const;
    const sections = rowMenuSections([...rows, unsectioned]).map(ids);
    expect(sections.flat()).toHaveLength(rows.length + 1);
    expect(sections[3]).toContain("document.details");
    expect(sections[3]).toContain("document.move");
  });

  it("keeps an action whose section is not one the menu knows, in the edit section", () => {
    const rows = actionsFor("row", context({ target: target() }));
    const unknown = { ...rows[0], id: "document.details", section: "bogus" } as unknown as (typeof rows)[number];
    const sections = rowMenuSections([...rows, unknown]).map(ids);
    expect(sections.flat()).toHaveLength(rows.length + 1);
    expect(sections[3]).toContain("document.details");
  });

  it("returns no sections for no actions", () => {
    expect(rowMenuSections([])).toEqual([]);
  });

  it("orders by section whatever order the actions arrive in, and keeps the arrival order inside a section", () => {
    const rows = actionsFor("row", context({ target: target() }));
    const shuffled = [...rows].reverse();
    const sections = rowMenuSections(shuffled).map(ids);
    expect(sections.map((section) => section.length)).toEqual([2, 3, 2, 2, 1]);
    expect(sections[1]).toEqual(["document.favorite", "document.share", "document.copy-link"]);
  });

  it("leaves the palette's own grouping and order alone", () => {
    expect(ids(actionsFor("palette", context({ target: target() })))).toEqual([
      "navigate.home",
      "navigate.inbox",
      "navigate.updates",
      "navigate.shares",
      "navigate.agents",
      "navigate.tasks",
      "navigate.agent-context",
      "navigate.graph",
      "navigate.search",
      "navigate.sources",

      "navigate.insights",
      "navigate.help",
      "navigate.toggle-nav",
      "create.document",
      "create.folder",
      "create.import",
      "document.agent-context",
      "document.export",
      "document.copy-link",
      "document.share",
      "document.favorite",
      "document.duplicate",
      "document.focus-mode",
      "document.details",
      "document.backlinks",
      "document.move",
      "document.archive",
    ]);
  });
});

describe("action registry — source.share", () => {
  const offered = (ctx: ActionContext) => ids(availableActions(ctx)).includes("source.share");
  const source = (status: "ACTIVE" | "ARCHIVED" = "ACTIVE") => ({ sourceId: "s1", label: "Notes", status });
  it("is offered to the confirmed owner on an active source, and asks the dialog for the source", () => {
    const ctx = context({ isPersonalOwner: true, confirmed: true, source: source() });
    expect(offered(ctx)).toBe(true);
    expect(availableActions(ctx).find((a) => a.id === "source.share")?.effect).toEqual({ kind: "share-source", sourceId: "s1", label: "Notes" });
  });
  it.each([
    ["an archived source", { source: source("ARCHIVED") }],
    ["a non-owner", { isPersonalOwner: false }],
    ["an unconfirmed caller", { confirmed: false }],
    ["no source", { source: undefined }],
  ])("is not offered for %s", (_, override) => {
    expect(offered(context({ isPersonalOwner: true, confirmed: true, source: source(), ...override }))).toBe(false);
  });
});

describe("page lock (page lock design)", () => {
  const lockIds = (overrides: Partial<ActionTarget>, extra: Partial<ActionContext> = {}) =>
    ids(availableActions(context({ target: target(overrides), ...extra }))).filter((id) => id === "document.lock" || id === "document.unlock");

  it("offers Lock on an unlocked page and Unlock on a locked one, in the menu and the palette", () => {
    expect(lockIds({ locked: false })).toEqual(["document.lock"]);
    expect(lockIds({ locked: true })).toEqual(["document.unlock"]);
    const lock = availableActions(context({ target: target({ locked: false }) })).find((action) => action.id === "document.lock");
    expect(lock).toMatchObject({ label: "Lock page", icon: "lock", section: "edit", surfaces: ["palette", "row"] });
    expect(ids(matchActions(availableActions(context({ target: target({ locked: true }) })), "unlock"))).toContain("document.unlock");
  });

  it("offers neither where the surface does not know the lock (a tree row)", () => {
    expect(lockIds({})).toEqual([]);
  });

  it("follows the same three axes as editing, on the current revision only", () => {
    for (const locked of [false, true]) {
      expect(lockIds({ locked }, { can: { ...allCapabilities, canWrite: false } })).toEqual([]);
      expect(lockIds({ locked }, { confirmed: false })).toEqual([]);
      expect(lockIds({ locked, ownership: "SOURCE_MANAGED" })).toEqual([]);
      expect(lockIds({ locked, status: "ARCHIVED" })).toEqual([]);
      expect(lockIds({ locked, sourceStatus: "ARCHIVED", status: "ARCHIVED" })).toEqual([]);
      expect(lockIds({ locked, revision: "HISTORICAL" })).toEqual([]);
    }
  });
});

// 2026-12-24-navigation-findability-design.md §1: every page a reader reaches by pointer is a palette row too.
describe("action registry — palette destinations", () => {
  const navigation = (overrides: Partial<ActionContext> = {}) =>
    availableActions(context(overrides)).filter((action) => action.group === "navigate");
  const href = (actions: readonly Action[], id: string) => {
    const effect = actions.find((action) => action.id === id)?.effect;
    return effect?.kind === "navigate" ? effect.href : undefined;
  };
  const noSearch = { ...allCapabilities, canSearch: false };

  it("lists My Space's destinations in the order the spec gives, Toggle navigation still last", () => {
    expect(ids(navigation({}))).toEqual([
      "navigate.home", "navigate.inbox", "navigate.updates", "navigate.shares", "navigate.agents", "navigate.tasks",
      "navigate.agent-context", "navigate.graph", "navigate.search", "navigate.sources",
      "navigate.insights", "navigate.help", "navigate.toggle-nav",
    ]);
  });

  it("sends each new row to its page", () => {
    const actions = navigation({});
    expect(href(actions, "navigate.inbox")).toBe("/w/w1/inbox");
    expect(href(actions, "navigate.updates")).toBe("/w/w1/updates");
    expect(href(actions, "navigate.agents")).toBe("/w/w1/agents");
    expect(href(actions, "navigate.tasks")).toBe("/w/w1/tasks");
    expect(href(actions, "navigate.insights")).toBe("/w/w1/profile");
    expect(href(actions, "navigate.help")).toBe("/help");
  });

  it("names each row for the reader", () => {
    const labels = Object.fromEntries(navigation({}).map((action) => [action.id, action.label]));
    expect(labels).toMatchObject({
      "navigate.inbox": "Go to Inbox", "navigate.updates": "Go to Updates", "navigate.agents": "Go to Agents",
      "navigate.tasks": "Go to Task results", "navigate.insights": "Go to Insights", "navigate.help": "Open user guide",
    });
  });

  it("offers Agents and Task results only with search, as the page switch's Agents is", () => {
    const actions = ids(navigation({ can: noSearch }));
    expect(actions).not.toContain("navigate.agents");
    expect(actions).not.toContain("navigate.tasks");
    expect(actions).toEqual(expect.arrayContaining(["navigate.inbox", "navigate.updates", "navigate.insights", "navigate.help"]));
  });

  it("finds each row by the words a reader would type", () => {
    const actions = availableActions(context());
    const found = (query: string) => ids(matchActions(actions, query));
    expect(found("notifications")).toContain("navigate.inbox");
    expect(found("feed")).toContain("navigate.updates");
    expect(found("browse documents")).toContain("navigate.home");
    expect(found("bindings")).toContain("navigate.agents");
    expect(found("task results")).toContain("navigate.tasks");
    expect(found("statistics")).toContain("navigate.insights");
    expect(found("guide")).toContain("navigate.help");
    expect(found("folder format")).toContain("navigate.help");
  });

  it("keeps every destination in the palette only, never on a row or the create menu", () => {
    for (const action of navigation({})) expect(action.surfaces, action.id).toEqual(["palette"]);
  });
});

describe("documentReadingActions", () => {
  const row = { documentId: "another", sourceId: "other", href: "/notes/another?includeArchived=true" };

  it("uses the displayed link and the selected document without disclosing editing commands", () => {
    const actions = documentReadingActions(row, true);
    expect(actions.map(action => action.effect)).toEqual([
      { kind: "side-peek", sourceId: "other", documentId: "another" },
      { kind: "open-new-tab", href: row.href },
      { kind: "copy-link", href: row.href },
      { kind: "command", command: "document.toggle-favorite", sourceId: "other", documentId: "another" },
    ]);
    expect(actions.at(-1)?.label).toBe("Remove from favorites");
    expect(documentReadingActions(row, false).at(-1)?.label).toBe("Add to favorites");
  });

  it("withholds favorite changes until ready and offers only navigation and copy on archived hits", () => {
    expect(documentReadingActions(row, undefined).map(action => action.id)).not.toContain("document.favorite");
    expect(documentReadingActions({ ...row, archived: true }, false).map(action => action.id))
      .toEqual(["document.open-new-tab", "document.copy-link"]);
  });
});
