// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnowledgeTree } from "@/components/knowledge/knowledge-tree";
import { PEEK_REQUEST_EVENT, type PeekRequest } from "@/components/knowledge/peek-request";
import type { Action } from "@/components/actions/action-registry";
import type { KnowledgeTreeItem } from "@/modules/knowledge/application/knowledge-query-service";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", async () => {
  const { createElement: h } = await import("react");
  return {
    default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
      void prefetch;
      return h("a", { href, ...rest }, children);
    },
  };
});

/**
 * Row keys (row-keyboard-actions spec §3–4): the key goes to the row in focus, the tree takes only the
 * keys it has declared for that kind of row, and what it does not take is left to the page.
 */

const doc = (label: string, position: number): KnowledgeTreeItem => ({
  type: "document", id: `n:${label}`, parentId: null, documentId: `d:${label}`, label, currentRevisionId: `r:${label}`, position, status: "ACTIVE",
});
const folder: KnowledgeTreeItem = { type: "folder", id: "n:F", parentId: null, label: "F", position: 2, status: "ACTIVE" };
const items = [doc("A", 0), doc("B", 1), folder];

const action = (id: Action["id"], shortcut: string): Action => ({
  id, label: id, group: id.startsWith("folder") ? "folder" : "document", icon: "open", keywords: [], shortcut, surfaces: ["row"],
  effect: { kind: "navigate", href: "/x" },
});
const favoriteAction = action("document.favorite", "F");
const newHereAction = action("folder.new-document", "C");

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

type Props = Partial<ComponentProps<typeof KnowledgeTree>>;
function render(props: Props = {}) {
  const onRunAction = props.onRunAction ?? vi.fn();
  act(() =>
    root.render(
      createElement(KnowledgeTree, {
        items,
        workspaceId: "w1",
        sourceId: "s1",
        favoriteDocumentIds: new Set<string>(),
        onToggleFavorite: () => {},
        documentActions: () => [favoriteAction],
        folderActions: () => [newHereAction],
        onRunAction,
        onReorder: async () => true,
        onMove: async () => true,
        ...props,
      }),
    ),
  );
  return { onRunAction };
}

const rowFor = (label: string) => container.querySelector<HTMLElement>(`[role=treeitem][aria-label="${label}"]`)!;

function press(target: HTMLElement, key: string, init: Partial<KeyboardEventInit> = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => { target.dispatchEvent(event); });
  return event;
}

describe("a key on the row in focus", () => {
  it("offers a separate preview action with its button as the focus origin", () => {
    render({ documentActions: () => [{
      id: "document.open-side-peek", label: "Open in side peek", group: "document", icon: "side-peek", keywords: [], surfaces: ["row"],
      effect: { kind: "side-peek", documentId: "d:A", sourceId: "s1" },
    }] });
    const row = rowFor("A");
    act(() => row.focus());
    const preview = row.querySelector<HTMLButtonElement>('button[aria-label="Open in side peek: A"]');
    expect(preview).not.toBeNull();
    let opened: PeekRequest | undefined;
    const listener = (event: Event) => { opened = (event as CustomEvent<PeekRequest>).detail; };
    window.addEventListener(PEEK_REQUEST_EVENT, listener, { once: true });
    try {
      act(() => preview?.click());
      expect(opened).toEqual({ documentId: "d:A", sourceId: "s1", opener: preview });
    } finally {
      window.removeEventListener(PEEK_REQUEST_EVENT, listener);
    }
  });

  it.each(["A", "F"])("does not intercept action letters on row %s", (label) => {
    const { onRunAction } = render();
    for (const key of ["f", "m", "c", "d", "r", "/"]) {
      expect(press(rowFor(label), key).defaultPrevented).toBe(false);
    }
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it("does not act on a modified key, a held key or a composed one", () => {
    const { onRunAction } = render();
    press(rowFor("A"), "f", { metaKey: true });
    press(rowFor("A"), "f", { ctrlKey: true });
    press(rowFor("A"), "f", { repeat: true });
    press(rowFor("A"), "f", { isComposing: true });
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it("does not act on a key typed into a field", () => {
    const { onRunAction } = render();
    const input = document.createElement("input");
    rowFor("A").appendChild(input);
    const event = press(input, "f");
    expect(onRunAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("does not act on a key that came from a menu inside the row", () => {
    const { onRunAction } = render();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const item = document.createElement("div");
    menu.appendChild(item);
    // Inside the row's subtree, so the event reaches the tree's handler and only the menu guard stops it.
    rowFor("A").appendChild(menu);
    const event = press(item, "f");
    expect(onRunAction).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("j and k", () => {
  it("are not moves when typed into a field inside the row", () => {
    render();
    act(() => rowFor("A").focus());
    const input = document.createElement("input");
    rowFor("A").appendChild(input);
    const event = press(input, "j");
    expect(document.activeElement).toBe(rowFor("A"));
    expect(event.defaultPrevented).toBe(false);
  });

  it("move the focus as the arrows do", () => {
    render();
    act(() => rowFor("A").focus());
    press(rowFor("A"), "j");
    expect(document.activeElement).toBe(rowFor("B"));
    press(rowFor("B"), "k");
    expect(document.activeElement).toBe(rowFor("A"));
  });

  it("stop at the ends, as the arrows do", () => {
    render();
    act(() => rowFor("A").focus());
    press(rowFor("A"), "k");
    expect(document.activeElement).toBe(rowFor("A"));
  });

  it("are not the arrows when a modifier is held (Alt+J is not a move)", () => {
    render();
    act(() => rowFor("A").focus());
    press(rowFor("A"), "j", { altKey: true });
    expect(document.activeElement).toBe(rowFor("A"));
  });
});

/** `2026-12-27-ui-review-fixes-design.md` §4: Tab enters the tree at one row, and goes on from that row out of the tree. */
describe("the tree's Tab stop", () => {
  const inFolder = (label: string, position: number): KnowledgeTreeItem => ({ ...doc(label, position), parentId: folder.id });
  const rowActions = () => [favoriteAction, {
    id: "document.open-side-peek" as const, label: "Open in side peek", group: "document" as const, icon: "side-peek" as const, keywords: [], surfaces: ["row" as const],
    effect: { kind: "side-peek" as const, documentId: "d:A", sourceId: "s1" },
  }];
  /** The rows Tab reaches anything in, in order. */
  const stops = () => {
    const reached = [...container.querySelectorAll<HTMLElement>('a[href], button, [tabindex]')].filter((element) => element.tabIndex >= 0);
    return [...new Set(reached.map((element) => element.closest<HTMLElement>('[role="treeitem"]')!.getAttribute("aria-label")))];
  };

  it("is the first row's until a row has been in focus, and its link and buttons with it", () => {
    render({ documentActions: rowActions });
    expect(stops()).toEqual(["A"]);
    const names = [...rowFor("A").querySelectorAll<HTMLElement>("a, button")].map((element) => [element.getAttribute("aria-label") ?? element.textContent, element.tabIndex]);
    expect(names).toEqual([["A", 0], ["Open in side peek: A", 0], ["Actions for A", 0], ["Add to favorites: A", 0]]);
    act(() => rowFor("A").focus());
    press(rowFor("A"), "ArrowDown");
    expect(stops()).toEqual(["B"]);
    press(rowFor("B"), "ArrowDown");
    expect(stops()).toEqual(["F"]);
  });

  it("is the open document's row, wherever that stands", () => {
    render({ items: [...items, inFolder("G", 0)], selectedDocumentId: "d:G" });
    expect(stops()).toEqual(["G"]);
  });

  it("goes to the open document's row when the row that had it is not shown any more, else to the first", () => {
    const nested = [...items, inFolder("G", 0), inFolder("H", 1)];
    render({ items: nested, selectedDocumentId: "d:B" });
    act(() => rowFor("G").focus());
    expect(stops()).toEqual(["G"]);
    act(() => rowFor("F").querySelector<HTMLButtonElement>("button")!.click());
    expect(rowFor("G")).toBeNull();
    // Closing a folder is acting on it: it has the stop.
    expect(stops()).toEqual(["F"]);
    render({ items: nested.filter((item) => item.label !== "F" && item.parentId === null), selectedDocumentId: "d:B" });
    expect(stops()).toEqual(["B"]);
    act(() => rowFor("A").focus());
    render({ items: nested, selectedDocumentId: "d:B", query: "H" });
    expect(stops()).toEqual(["F"]);
  });

  it("follows the pointer to a folder's own button, but not from a row inside it", () => {
    render({ items: [...items, inFolder("G", 0)] });
    act(() => rowFor("F").querySelector<HTMLButtonElement>('button[aria-label="Actions for F"]')!.focus());
    expect(stops()).toEqual(["F"]);
    act(() => rowFor("G").querySelector<HTMLButtonElement>('button[aria-label="Actions for G"]')!.focus());
    expect(stops()).toEqual(["G"]);
  });

  it("is mounted, with the rows the arrows go to, where only a window of the tree is", () => {
    const children = Array.from({ length: 180 }, (_, i) => inFolder("Note " + i, i));
    render({ items: [folder, ...children], selectedDocumentId: "d:Note 160", documentActions: () => [] });
    expect(stops()).toEqual(["Note 160"]);
    expect(rowFor("Note 159")).not.toBeNull();
    expect(rowFor("Note 161")).not.toBeNull();
  });
});

// Home path and tree star spec (2026-12-10) §2: a favourite's star is a row action, shown on hover and focus, muted.
describe("the favourite star", () => {
  it("is a muted row action for a favourite too, and stays filled", () => {
    render({ favoriteDocumentIds: new Set(["d:A"]) });
    const star = rowFor("A").querySelector<HTMLButtonElement>('button[aria-label="Remove from favorites: A"]')!;
    // One of the row's floated actions, so it takes no width from the name (2026-12-27 §3).
    expect(star.closest(".kh-row-action")!.className).toContain("absolute");
    expect(star.className).toContain("text-kh-text-muted");
    expect(star.className).not.toContain("text-kh-selected-text");
    expect(star.querySelector("svg")!.getAttribute("fill")).toBe("currentColor");
  });
});

it("keeps nested selections and both keyboard neighbours mounted outside the initial tree window", () => {
  const children = Array.from({ length: 180 }, (_, i) => ({ ...doc("Note " + i, i), parentId: folder.id }));
  render({ items: [folder, ...children], selectedDocumentId: "d:Note 160", documentActions: () => [] });
  expect(container.querySelectorAll('[role="treeitem"]').length).toBeLessThan(60);
  expect(rowFor("Note 100")).toBeNull();
  const selected = rowFor("Note 160");
  expect(selected.getAttribute("aria-setsize")).toBe("180");
  expect(selected.getAttribute("aria-posinset")).toBe("161");
  act(() => selected.focus());
  press(selected, "ArrowDown");
  expect(document.activeElement).toBe(rowFor("Note 161"));
  press(rowFor("Note 161"), "ArrowLeft");
  expect(document.activeElement).toBe(rowFor("F"));
  render({ items: [folder, ...children], query: "Note 100" });
  expect(rowFor("Note 100").getAttribute("aria-level")).toBe("2");
});
