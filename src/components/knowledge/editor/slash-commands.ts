import { editorViewOptionsCtx } from "@milkdown/kit/core";
import type { Ctx, MilkdownPlugin } from "@milkdown/kit/ctx";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, Selection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { CalendarDays, Code, Copy, Heading1, Heading2, Heading3, ImagePlus, Info, Link2, List, ListCollapse, ListOrdered, ListTodo, Minus, Network, Quote, Table, Type, type LucideIcon } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { blockKind, canTurnInto, codeText, dispatchBlockAction, duplicateBlock, insertAfterListItem, replaceListItem, turnInto, type BlockKind } from "./block-actions";
import { sections } from "./outline-sections";
import { BLOCK_BY_ALT_DIGIT, TURN_OPTIONS } from "./block-turn-options";
import { detailsSkeleton, insertDetailsSkeleton, toggleHeadingSkeleton } from "./details-toggle";
import { UNRECORDED_EDIT } from "./unrecorded-edit";
import { isoDate } from "./date-text";
import { typingCode } from "./typing-code";
import { keepsAsText } from "./wiki-link";

// `aliases` match by prefix (what a Notion hand types: /h2, /todo, /ul); label and `words` match anywhere.
const commands = [
  { id: "text", label: "Text", hint: "Plain paragraph", words: "paragraph 文字 段落", aliases: ["p"], group: "Basic blocks", Icon: Type },
  { id: "h1", label: "Heading 1", hint: "Large heading", words: "title 標題", aliases: ["h1"], group: "Basic blocks", Icon: Heading1 },
  { id: "h2", label: "Heading 2", hint: "Section heading", words: "title 標題", aliases: ["h2"], group: "Basic blocks", Icon: Heading2 },
  { id: "h3", label: "Heading 3", hint: "Small heading", words: "title 標題", aliases: ["h3"], group: "Basic blocks", Icon: Heading3 },
  { id: "bullet", label: "Bulleted list", hint: "Unordered items", words: "list 清單", aliases: ["ul", "bullet"], group: "Lists", Icon: List },
  { id: "ordered", label: "Numbered list", hint: "Ordered steps", words: "list 清單", aliases: ["ol", "number"], group: "Lists", Icon: ListOrdered },
  { id: "task", label: "To-do list", hint: "Tasks with checkboxes", words: "task checklist 待辦", aliases: ["todo", "checkbox"], group: "Lists", Icon: ListTodo },
  { id: "quote", label: "Quote", hint: "A block quotation", words: "blockquote 引用", aliases: ["quote"], group: "Blocks", Icon: Quote },
  { id: "code", label: "Code", hint: "A fenced code block", words: "程式碼", aliases: ["code"], group: "Blocks", Icon: Code },
  { id: "divider", label: "Divider", hint: "A horizontal rule", words: "hr line 分隔線", aliases: ["hr", "line"], group: "Blocks", Icon: Minus },
  { id: "table", label: "Table", hint: "A simple 2×2 table", words: "table 表格", aliases: ["table"], group: "Blocks", Icon: Table },
  { id: "toggle", label: "Toggle", hint: "A collapsible section", words: "toggle fold collapsible 折疊", aliases: ["toggle"], group: "Blocks", Icon: ListCollapse },
  // A toggle whose title is a heading (2026-12-05 toggle heading spec, decision 6).
  { id: "toggleH1", label: "Toggle heading 1", hint: "Collapsible heading", words: "fold 折疊 標題", aliases: ["th1"], group: "Blocks", Icon: ListCollapse },
  { id: "toggleH2", label: "Toggle heading 2", hint: "Collapsible heading", words: "fold 折疊 標題", aliases: ["th2"], group: "Blocks", Icon: ListCollapse },
  { id: "toggleH3", label: "Toggle heading 3", hint: "Collapsible heading", words: "fold 折疊 標題", aliases: ["th3"], group: "Blocks", Icon: ListCollapse },
  // The reader's callout glyph for a note (markdown-callout.tsx).
  { id: "callout", label: "Callout", hint: "A highlighted note", words: "callout note 提示 標註", aliases: ["callout"], group: "Blocks", Icon: Info },
  // A fenced `mermaid` block: the reader and the code preview already draw it.
  { id: "diagram", label: "Diagram", hint: "A Mermaid diagram", words: "mermaid flowchart chart 圖表 流程圖", aliases: ["mermaid"], group: "Blocks", Icon: Network },
  { id: "image", label: "Image", hint: "Upload a photo or screenshot", words: "photo picture 圖片 照片", aliases: ["image", "圖片"], group: "Blocks", Icon: ImagePlus },
  { id: "date", label: "Today's date", hint: "Writes today's date", words: "today now 日期 今天", aliases: ["date", "today"], group: "Basic blocks", Icon: CalendarDays },
  { id: "link", label: "Page link", hint: "Another page in this workspace", words: "link to page document wiki 連結 頁面", aliases: ["page"], group: "Links", Icon: Link2 },
  { id: "toc", label: "Table of contents", hint: "Insert links to current headings", words: "目錄", aliases: ["toc"], group: "Links", Icon: List },
  { id: "duplicate", label: "Duplicate", hint: "Copy this block below", words: "複製", aliases: ["duplicate", "複製"], group: "Actions", Icon: Copy },
] as const;

const turnAliases = {
  paragraph: ["turn paragraph", "轉為文字", "轉為段落"],
  h1: ["turn heading", "turn h1", "轉為標題", "轉為標題1", "轉為標題 1"],
  h2: ["turn h2", "轉為標題2", "轉為標題 2"],
  h3: ["turn h3", "轉為標題3", "轉為標題 3"],
  bullet: ["turn bullet", "turn ul", "轉為項目清單"],
  ordered: ["turn numbered", "turn ol", "轉為編號清單"],
  task: ["turn todo", "turn to-do", "轉為待辦"],
  quote: ["轉為引用"],
  code: ["轉為程式碼"],
  toggle: ["轉為折疊"],
  toggleH1: ["turn th1", "轉為折疊標題1", "轉為折疊標題 1"],
  toggleH2: ["turn th2", "轉為折疊標題2", "轉為折疊標題 2"],
  toggleH3: ["turn th3", "轉為折疊標題3", "轉為折疊標題 3"],
  callout: ["轉為提示", "轉為標註"],
} satisfies Record<TurnKind, string[]>;

type TurnKind = typeof TURN_OPTIONS[number][0];
const turnCommands = TURN_OPTIONS.map(([target, label]) => {
  const insert = commands.find(command => command.id === (target === "paragraph" ? "text" : target))!;
  const name = target === "task" ? "to-do" : label.toLowerCase();
  return {
    id: `turn${target[0].toUpperCase()}${target.slice(1)}` as `turn${Capitalize<TurnKind>}`,
    target, label: `Turn into ${name}`, hint: "Convert this block", words: "",
    aliases: [`turn ${name}`, ...turnAliases[target]], group: "Actions", Icon: insert.Icon,
  } as const;
});
const originalTurnOrder: readonly TurnKind[] = ["task", "h1", "h2", "h3", "quote"];
const allCommands = [...commands,
  ...originalTurnOrder.map(target => turnCommands.find(command => command.target === target)!),
  ...turnCommands.filter(command => !originalTurnOrder.includes(command.target)),
];
type Command = typeof allCommands[number];
// Insertion rows teach Markdown. Conversion rows show the keys that act on the current block.
const syntax: Partial<Record<Command["id"], string>> = {
  h1: "#", h2: "##", h3: "###", bullet: "-", ordered: "1.", task: "- [ ]",
  quote: ">", code: "```", divider: "---", link: "[[", callout: "> [!NOTE]", diagram: "```mermaid",
};
function commandHint(command: Command): string {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  if (command.id === "duplicate") return mac ? "⌘D" : "Ctrl+D";
  if ("target" in command) {
    const digit = Object.keys(BLOCK_BY_ALT_DIGIT).find(key => BLOCK_BY_ALT_DIGIT[key] === command.target);
    if (digit) return (mac ? "⌘⌥" : "Ctrl+Alt+") + digit;
  }
  return syntax[command.id] ?? "/" + command.aliases[0];
}

const RECENT_KEY = "kh-recent-slash-commands";
const RECENT_LIMIT = 4;

function recentCommands(): Command[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(ids)) return [];
    return [...new Set(ids)].flatMap(id => allCommands.find(command => command.id === id) ?? []).slice(0, RECENT_LIMIT);
  } catch { return []; }
}

function rememberCommand(command: Command): void {
  const ids = [command, ...recentCommands().filter(old => old !== command)].slice(0, RECENT_LIMIT).map(item => item.id);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(ids)); } catch { /* Slash commands still work without storage. */ }
}

/** The block kind a command turns a block into, where it is one Turn into also offers. */
export const COMMAND_KIND: Partial<Record<Command["id"], BlockKind>> = {
  text: "paragraph", h1: "h1", h2: "h2", h3: "h3", bullet: "bullet", ordered: "ordered", task: "task", quote: "quote", code: "code", toggle: "toggle", callout: "callout",
  toggleH1: "toggleH1", toggleH2: "toggleH2", toggleH3: "toggleH3",
};
/**
 * `pos`: the paragraph's position; `from`: its "/"; `inline`: the "/" follows text on the line (keys spec, decision 7);
 * `item`: the list item whose first paragraph this is, or null for a top-level paragraph (list commands spec, decision 1).
 */
type Trigger = { pos: number; from: number; query: string; inline: boolean; item: number | null };
/**
 * `added`: the paragraph whose "/" `+` wrote (spec decision 15, deviation), held while its list is open there.
 * Dismissing that list with the "/" alone on the line takes the "/" back; anything typed after it stays.
 */
type State = { trigger: Trigger | null; dismissed: number | null; index: number; added: number | null };
const OPEN = "khOpenBlockList";
const key = new PluginKey<State>("khSlashCommands");
let sequence = 0;

/**
 * Where a "/" may open the list: a top-level paragraph, or a list item's first paragraph, quoted or not (list commands
 * spec, decision 1). The paragraph's position and its item's, or null.
 */
function line(state: EditorState): { pos: number; item: number | null } | null {
  const { $from } = state.selection;
  if ($from.parent.type.name !== "paragraph") return null;
  if ($from.depth === 1) return { pos: $from.before(1), item: null };
  if ($from.node(-1).type.name === "list_item" && $from.index(-1) === 0) return { pos: $from.before(), item: $from.before(-1) };
  return null;
}

function detect(state: EditorState): Trigger | null {
  const { $from, empty } = state.selection;
  const at = empty ? line(state) : null;
  if (!at || $from.parentOffset !== $from.parent.content.size) return null;
  // A line whose formatted words were deleted types its "/" in that formatting; only inline code and link text keep a
  // "/" as text, as mid-line (small-keys spec, decision 4). The chosen block replaces the line, formatting and all.
  if ($from.parent.childCount !== 1 || !$from.parent.firstChild?.isText || $from.parent.firstChild.marks.some(keepsAsText)) return null;
  // The full-width "／" is what a Chinese keyboard types for it; the chosen block takes out either.
  const match = /^[/／]([^/／\n]{0,40})$/.exec($from.parent.textContent);
  // A colon query belongs to the emoji list; both menus must not claim the same line.
  return match && !match[1].includes(":") ? { ...at, from: $from.start(), query: match[1].toLowerCase().trim(), inline: false } : null;
}
/**
 * A "/" after a space later in a line opens the list too, as Notion's does; the chosen block goes below
 * the line, and "/query" is taken out of it. A query nothing matches lets go, so a path typed as text
 * (" /usr") does not keep a list open.
 */
function detectInline(state: EditorState): Trigger | null {
  const { $from, empty } = state.selection;
  const at = empty ? line(state) : null;
  if (!at) return null;
  // Inline code and link text are where a "/" is a path or an address, not a command; other marks are not in its way.
  if ((state.storedMarks ?? $from.marks()).some(keepsAsText)) return null;
  // Marks do not matter to a "/" (after **bold** is as good a place as after plain words), and an inline node
  // (a wikilink, a line break) reads as one character, which is not a word character either.
  const match = /(?:^|[\s\ufffc])[/／]((?:turn[ \u00a0]|轉為(?:折疊)?標題[ \u00a0])[^/／:\n\ufffc]{0,35}|[^\s/／:\ufffc]{0,40})$/i.exec($from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc"));
  if (!match) return null;
  const from = $from.pos - match[1].length - 1;
  const query = match[1].toLowerCase().replace(/\u00a0/g, " ");
  // A command at the start of existing text can turn that paragraph in place.
  if (from === $from.start() && !/^(turn|轉為)/.test(query)) return null;
  const block = state.doc.nodeAt(at.item ?? at.pos)!;
  if (!matchingCommands(query, block).length) return null;
  return { ...at, from, query, inline: from !== $from.start() };
}
/**
 * What `+` does after inserting an empty paragraph or an empty list item, as Notion's does: writes a visible "/" there,
 * so the list opens through the same path a typed "/" takes and what is typed next is that "/"'s query (list commands
 * spec, decision 4). Only where the list is installed.
 */
export function openBlockList(view: EditorView): boolean {
  const { $from, empty } = view.state.selection;
  if (!view.editable || !key.get(view.state) || !empty || !line(view.state) || $from.parent.content.size) return false;
  // Plain, whatever marks are stored on the empty line (Bold tapped first on the phone bar): `detect` rejects a "/" that
  // carries one, so a marked "/" would open no list and be saved as `**/**`.
  // The bar's typing-code mode (Inline code tapped on this empty line) ends here, or it would store code again for the query.
  view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.text("/"), false).setMeta(OPEN, true).setMeta(typingCode, false));
  return true;
}
/**
 * What the phone formatting bar's `/` writes at the caret, or null where a "/" would open no list (2026-12-05 mobile
 * format bar spec, decision 4): an empty line takes `openBlockList`'s path; after text, a "/" (a space first unless
 * one is there) is what a typed "/" would be, so `detectInline` opens the list. A selection, a line's start before
 * text, inline code or a link, and any block where `/` opens nothing (a heading, a code block) give null.
 */
function slashAtCaret(state: EditorState): "open" | string | null {
  const { $from, empty } = state.selection;
  if (!empty || !line(state)) return null;
  if (!$from.parent.content.size) return "open";
  if ($from.parentOffset === 0 || (state.storedMarks ?? $from.marks()).some(keepsAsText)) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  return /[\s\ufffc]$/.test(before) ? "/" : " /";
}
/** Whether the bar's `/` can open the list here. */
export function canOpenBlockListAtCaret(state: EditorState): boolean {
  return slashAtCaret(state) !== null;
}
/** The bar's `/`: opens the block list at the caret as the keyboard's "/" (or `+` on an empty line) would. */
export function openBlockListAtCaret(view: EditorView): boolean {
  const text = view.editable && key.get(view.state) ? slashAtCaret(view.state) : null;
  if (text === null) return false;
  if (text === "open") return openBlockList(view);
  view.dispatch(view.state.tr.insertText(text).scrollIntoView());
  return true;
}
/** The lone "/" `+` wrote, still alone on its line: [from, to) to take back, or null. */
function loneSlash(state: EditorState, pos: number): [number, number] | null {
  const node = pos < state.doc.content.size ? state.doc.nodeAt(pos) : null;
  if (node?.type.name !== "paragraph" || node.childCount !== 1 || !node.firstChild!.isText || node.firstChild!.marks.length || node.textContent !== "/") return null;
  return [pos + 1, pos + 2];
}

/**
 * Rows for a query, case-insensitively, each group in list order: an alias it equals, a label it
 * begins, a word of the label or `words` it begins, an alias it begins, then label or `words` holding
 * it. So `/h2` is Heading 2, `/t` is Text rather than To-do by way of `todo`, and `/li` is a list
 * rather than Divider by way of `line`.
 */
export function matchingCommands(query: string, block?: ProseNode): readonly Command[] {
  const q = query.toLowerCase().replace(/\u00a0/g, " ").trim();
  const explicitTurn = /^(?:turn(?: |$)|轉為)/.test(q);
  const available = allCommands.filter(command => {
    if (command.id === "toc") return q === "toc" || q === "目錄" || q === "table of contents";
    if (!("target" in command)) return true;
    // Keep the existing short searches and the unfiltered menu familiar. /turn shows the full set.
    if (!explicitTurn && !originalTurnOrder.includes(command.target)) return false;
    return !block || canTurnInto(block, command.target);
  });
  // Rows are shown under one heading each, in this order; the rank inside a group is preserved.
  const order = ["Basic blocks", "Lists", "Blocks", "Links", "Actions"] as const;
  const groups = [
    (command: Command) => command.aliases.some(alias => alias === q),
    (command: Command) => command.label.toLowerCase().startsWith(q),
    (command: Command) => `${command.label} ${command.words}`.toLowerCase().split(/\s+/).some(word => word.startsWith(q)),
    (command: Command) => command.aliases.some(alias => alias.startsWith(q)),
    (command: Command) => `${command.label} ${command.words}`.toLowerCase().includes(q),
  ];
  const found: Command[] = [];
  for (const test of groups) for (const command of available) if (!found.includes(command) && test(command)) found.push(command);
  // Each heading appears once, and a group keeps the best rank of its rows: a label prefix in one
  // group still outranks a word match in another, while the rows of one heading stay together.
  const rankOf = (command: Command) => groups.findIndex(test => test(command));
  const orderIndex = (command: Command) => order.indexOf(command.group as typeof order[number]);
  const groupRank = new Map<string, number>();
  for (const command of found) groupRank.set(command.group, Math.min(groupRank.get(command.group) ?? Infinity, rankOf(command)));
  return [...found].sort((a, b) =>
    (groupRank.get(a.group)! - groupRank.get(b.group)!) ||
    (orderIndex(a) - orderIndex(b)) ||
    (rankOf(a) - rankOf(b)) ||
    (found.indexOf(a) - found.indexOf(b)));
}

/** Each row's 16px Lucide glyph, drawn once from lucide-react as reader-hints.ts draws a callout's, then cloned. */
const glyphs = new Map<string, SVGElement>();
export function glyph(Icon: LucideIcon, className = "size-4 shrink-0 text-kh-text-muted"): SVGElement {
  const cacheKey = `${Icon.displayName ?? ""}|${className}`;
  let svg = glyphs.get(cacheKey);
  if (!svg) {
    const markup = renderToStaticMarkup(createElement(Icon, { "aria-hidden": true, className }));
    svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement as unknown as SVGElement;
    glyphs.set(cacheKey, svg);
  }
  return document.importNode(svg, true);
}

/**
 * The unfiltered list wrapped into three columns at group boundaries, in its own order (2026-12-24 slash menu columns
 * spec): Recent, Basic blocks and Lists; Blocks; Links and Actions. So ArrowDown runs as it does in the single column.
 * Only for a "/" alone on its line, on a viewport at least 48rem wide (room for three columns of the longest key hints),
 * and for a fine pointer: a one-line row is 30px, under the 40px a coarse pointer is given. A group not named here
 * stays in the column of the group before it, so no column can take the order apart.
 */
const COLUMN_OF: Record<string, number> = { Recent: 0, "Basic blocks": 0, Lists: 0, Blocks: 1, Links: 2, Actions: 2 };
const COLUMNS_MEDIA = "(min-width: 48rem) and (pointer: fine)";
const roomForColumns = () => typeof window.matchMedia === "function" && window.matchMedia(COLUMNS_MEDIA).matches;

type Section = { group: string; commands: Command[] };
/** Where a row is in columns: its column, and its height there in rows, a group heading counting as one. */
type Cell = { column: number; slot: number };

/** The rows under one heading each, in order; the first `recent` rows are Recent. */
function sectionsOf(listed: readonly Command[], recent: number): Section[] {
  const sections: Section[] = [];
  listed.forEach((command, index) => {
    const group = index < recent ? "Recent" : command.group;
    if (sections.at(-1)?.group !== group) sections.push({ group, commands: [] });
    sections.at(-1)!.commands.push(command);
  });
  return sections;
}

function columnsOf(sections: readonly Section[]): Section[][] {
  const columns: Section[][] = [[], [], []];
  let column = 0;
  for (const section of sections) {
    column = Math.max(column, COLUMN_OF[section.group] ?? column);
    columns[column].push(section);
  }
  return columns.filter(rows => rows.length);
}

/**
 * Where the list goes (`top`), and the height it is cut to (`maxHeight`, else its own): 4px under the caret when it fits
 * there, else 4px above it, 8px from the viewport's edge either way; where it fits neither, on the roomier side, cut to
 * fit, so it never covers the line being typed. A caret scrolled out of sight leaves the list on screen, since it still
 * takes the keys. `caret` is the "/"'s box and `height` the list's own, both in viewport pixels.
 */
export function placeList(caret: { top: number; bottom: number }, height: number, viewport: number): { top: number; maxHeight: number | null } {
  const roomBelow = viewport - 8 - (caret.bottom + 4);
  const roomAbove = caret.top - 4 - 8;
  const cut = height > roomBelow && height > roomAbove;
  const below = height <= roomBelow || (cut && roomBelow >= roomAbove);
  const shown = cut ? Math.max(0, below ? roomBelow : roomAbove) : height;
  const top = below ? caret.bottom + 4 : caret.top - 4 - shown;
  return { top: Math.min(Math.max(8, top), Math.max(8, viewport - 8 - shown)), maxHeight: cut ? shown : null };
}

/** A group's heading: muted `caption` text, not an option. */
function groupHeading(group: string): HTMLElement {
  const heading = document.createElement("div");
  heading.className = "px-2 pb-1 pt-2 text-caption text-kh-text-muted";
  heading.setAttribute("data-slash-group", group);
  heading.setAttribute("role", "presentation");
  heading.setAttribute("aria-hidden", "true");
  heading.textContent = group;
  return heading;
}

/**
 * One option: glyph, label, description, key hint. `oneLine` (columns) keeps the description as screen-reader text, so
 * what is announced is the same in both layouts.
 */
function commandRow(command: Command, id: string, selected: boolean, oneLine: boolean): HTMLElement {
  const row = document.createElement("div");
  row.id = id;
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", String(selected));
  row.className = "kh-slash-option";
  const text = document.createElement("span"); text.className = "flex min-w-0 flex-col";
  const label = document.createElement("span"); label.textContent = command.label;
  if (oneLine) label.className = "truncate";
  const hint = document.createElement("span"); hint.className = oneLine ? "sr-only" : "text-caption text-kh-text-muted"; hint.textContent = command.hint;
  text.append(label, hint);
  const keys = document.createElement("kbd");
  keys.className = "ml-auto shrink-0 whitespace-nowrap rounded-sm bg-kh-bg-subtle px-1 text-micro text-kh-text-muted";
  keys.textContent = commandHint(command);
  row.append(glyph(command.Icon), text, keys);
  return row;
}

/** ArrowLeft or ArrowRight: in the next column, wrapping, the row nearest the same height; the upper one on a tie. */
function sideways(cells: readonly Cell[], active: number, step: 1 | -1): number {
  const columns = [...new Set(cells.map(cell => cell.column))];
  const here = cells[active];
  if (!here || columns.length < 2) return active;
  const target = columns[(columns.indexOf(here.column) + step + columns.length) % columns.length];
  let best = active;
  let distance = Infinity;
  cells.forEach((cell, index) => {
    if (cell.column === target && Math.abs(cell.slot - here.slot) < distance) { best = index; distance = Math.abs(cell.slot - here.slot); }
  });
  return best;
}

export function slashCommands(imagePicker?: () => (() => void) | undefined): { plugins: MilkdownPlugin[]; configure: (ctx: Ctx) => void } {
  let visible = false;
  let shown: readonly Command[] = [];
  /** Set while the list is in columns, one per row of `shown`; null for the single column. */
  let cells: Cell[] | null = null;
  /** The row the pointer last moved onto, which the footer describes until a key moves the row in force. */
  let hovered: Command | null = null;
  /**
   * Where the pointer was last seen over a row. Every key draws the rows again, and Chrome sends `mouseenter` to a row
   * drawn under a still pointer; only a move to another place points at a row.
   */
  let pointer = { x: Number.NaN, y: Number.NaN };

  function choose(view: EditorView, command: Command) {
    const trigger = key.getState(view.state)?.trigger;
    if (!view.editable || !trigger) return;
    if (command.id === "image") {
      const chooseFiles = imagePicker?.();
      if (!chooseFiles) return;
      rememberCommand(command);
      // The picker needs this user activation. Clear just the query first,
      // so the usual upload path can capture the caret and undo the insert
      // without bringing back the slash command.
      const tr = view.state.tr.delete(trigger.from, view.state.selection.from);
      view.dispatch(tr.setMeta("addToHistory", false).setMeta(UNRECORDED_EDIT, true));
      chooseFiles();
      return;
    }
    rememberCommand(command);
    const { nodes } = view.state.schema;
    const current = view.state.doc.nodeAt(trigger.pos)!;
    if (command.id === "duplicate" || "target" in command) {
      const { doc, selection, tr } = view.state;
      const hasSeparator = trigger.inline && /^[ \u00a0]$/.test(doc.textBetween(trigger.from - 1, trigger.from));
      const from = hasSeparator ? trigger.from - 1 : trigger.from;
      const pos = trigger.item ?? trigger.pos;
      if ("target" in command && !canTurnInto(doc.nodeAt(pos)!, command.target)) return;
      const offset = from - selection.$from.start();
      // Undo the block action back to the clean original, even after pauses while typing the query.
      view.dispatch(tr.delete(from, selection.from).setMeta("addToHistory", false).setMeta(UNRECORDED_EDIT, true));
      if (command.id === "duplicate") duplicateBlock(view, pos);
      else {
        const tr = view.state.tr;
        const source = tr.doc.nodeAt(trigger.pos)!;
        const caret = turnInto(tr, pos, command.target);
        if (caret !== null) {
          const start = Selection.near(tr.doc.resolve(caret)).$from;
          const convertedOffset = command.target === "code" ? codeText(source, offset).length : offset;
          dispatchBlockAction(view, tr, Math.min(start.pos + convertedOffset, start.end()));
        }
      }
      return;
    }
    if (command.id === "toc") {
      const { schema } = view.state;
      const items = sections(view.state.doc).filter(h => h.depth <= 4 && h.text).slice(0, 200).map(h => {
        const label = schema.text(h.text, [schema.marks.link.create({ href: "#" + h.slug })]);
        return nodes.list_item.create({ listType: "bullet", label: "-" }, nodes.paragraph.create(null, label));
      });
      if (!items.length || trigger.item !== null || trigger.inline) return;
      const list = nodes.bullet_list.create(null, items);
      const tr = view.state.tr.replaceWith(trigger.pos, trigger.pos + current.nodeSize, [list, nodes.paragraph.create()]);
      dispatchBlockAction(view, tr, trigger.pos + list.nodeSize + 1);
      return;
    }
    if (command.id === "date") {
      // Text, not a block: today's date goes where the "/query" was (ISO, the way a Markdown note dates a line).
      const date = isoDate();
      const caretAt = view.state.selection.from;
      if (trigger.inline) dispatchBlockAction(view, view.state.tr.insertText(date, trigger.from, caretAt), trigger.from + date.length);
      else if (trigger.item !== null) dispatchBlockAction(view, view.state.tr.replaceWith(trigger.from, caretAt, view.state.schema.text(date)), trigger.from + date.length);
      else dispatchBlockAction(view, view.state.tr.replaceWith(trigger.pos, trigger.pos + current.nodeSize, nodes.paragraph.create(null, view.state.schema.text(date))), trigger.pos + 1 + date.length);
      return;
    }
    if (trigger.item !== null) { chooseInItem(view, command, trigger, trigger.item); return; }
    if (trigger.inline) {
      const caretAt = view.state.selection.from;
      if (command.id === "link") {
        dispatchBlockAction(view, view.state.tr.insertText("[[", trigger.from, caretAt), trigger.from + 2);
        return;
      }
      const tr = view.state.tr.delete(trigger.from, caretAt);
      const below = trigger.pos + current.nodeSize - (caretAt - trigger.from);
      if (command.id === "toggle") { insertDetailsSkeleton(view, below, below, "", "summary", tr); return; }
      const [node, caret] = blockFor(view, command);
      tr.insert(below, node);
      dispatchBlockAction(view, tr, below + caret);
      return;
    }
    if (command.id === "link") {
      // Hand off to the `[[` list that already knows how to write a wikilink: the next thing typed
      // is that link's target, and dismissing it leaves the text as typed.
      const paragraph = nodes.paragraph.create(null, view.state.schema.text("[["));
      dispatchBlockAction(view, view.state.tr.replaceWith(trigger.pos, trigger.pos + current.nodeSize, paragraph), trigger.pos + 3);
      return;
    }
    if (command.id === "toggle") {
      insertDetailsSkeleton(view, trigger.pos, trigger.pos + current.nodeSize, "", "summary");
      return;
    }
    const [node, caret] = blockFor(view, command);
    dispatchBlockAction(view, view.state.tr.replaceWith(trigger.pos, trigger.pos + current.nodeSize, node), trigger.pos + caret);
  }

  /**
   * A choice in a list item (list commands spec, decisions 2 and 3), one transaction: the "/query" goes, then the item
   * turns (with "/query" alone on its line) or the block goes below it, at its level. A page link writes inline.
   */
  function chooseInItem(view: EditorView, command: Command, trigger: Trigger, itemPos: number) {
    const caretAt = view.state.selection.from;
    if (command.id === "link") {
      const tr = trigger.inline ? view.state.tr.insertText("[[", trigger.from, caretAt)
        : view.state.tr.replaceWith(trigger.from, caretAt, view.state.schema.text("[["));
      dispatchBlockAction(view, tr, trigger.from + 2);
      return;
    }
    const tr = view.state.tr.delete(trigger.from, caretAt);
    const item = tr.doc.nodeAt(itemPos)!;
    const kind = COMMAND_KIND[command.id];
    const [made, offset] = blockFor(view, command);
    // A divider brings an empty line after it, as at the top level, and the caret goes there: the next key neither
    // replaces the divider nor types into the next item.
    const nodes = Array.isArray(made) ? made : [made];
    const caret = offset;
    if (!trigger.inline) {
      // The item's own kind keeps it as it is; another list kind or a leaf turns it as Turn into does.
      if (kind && kind === blockKind(item)) { dispatchBlockAction(view, tr, trigger.from); return; }
      if (kind && canTurnInto(item, kind)) {
        const turned = turnInto(tr, itemPos, kind);
        if (turned !== null) { dispatchBlockAction(view, tr, turned); return; }
      }
      // A block Turn into does not make from an item (a divider, a table, a diagram, a toggle or a callout) replaces it,
      // where that drops nothing: an item with a nested list keeps it, and the block goes below instead.
      if (item.childCount === 1) {
        dispatchBlockAction(view, tr, replaceListItem(tr, itemPos, nodes) + caret);
        return;
      }
    }
    // A list kind adds one item: after this one if it is the same kind (a sibling), else in a list of its own.
    const list = nodes[0].type.name === "bullet_list" || nodes[0].type.name === "ordered_list";
    const at = insertAfterListItem(tr, itemPos, list ? [nodes[0].firstChild!] : nodes);
    // From a sibling item or a new list the caret finds the item's line; any other block gives its own offset.
    dispatchBlockAction(view, tr, at + (list ? 1 : caret));
  }

  /** The block a command makes, with the caret's offset from the block's start. */
  function blockFor(view: EditorView, command: Command): [ProseNode | ProseNode[], number] {
    const { nodes } = view.state.schema;
    const paragraph = nodes.paragraph.create();
    let node = paragraph;
    if (command.id.startsWith("h")) node = nodes.heading.create({ level: Number(command.id.slice(1)) });
    if (command.id === "quote") node = nodes.blockquote.create(null, paragraph);
    if (command.id === "code") node = nodes.code_block.create();
    let caret = 1;
    if (command.id === "diagram") {
      const sample = "flowchart TD\n  A[Start] --> B[Done]";
      node = nodes.code_block.create({ language: "mermaid" }, view.state.schema.text(sample));
      caret = 1 + sample.length;
    }
    if (command.id === "bullet" || command.id === "ordered" || command.id === "task") {
      const ordered = command.id === "ordered";
      const item = nodes.list_item.create({ listType: ordered ? "ordered" : "bullet", label: ordered ? "1." : "-", ...(command.id === "task" ? { checked: false } : {}) }, paragraph);
      node = (ordered ? nodes.ordered_list : nodes.bullet_list).create(ordered ? { order: 1 } : null, item);
    }
    if (command.id === "table") {
      const cell = () => nodes.table_cell.create(null, nodes.paragraph.create());
      const header = () => nodes.table_header.create(null, nodes.paragraph.create());
      node = nodes.table.create(null, [
        nodes.table_header_row.create(null, [header(), header()]),
        nodes.table_row.create(null, [cell(), cell()]),
      ]);
    }
    if (command.id === "toggle") {
      node = detailsSkeleton(view.state.schema);
      caret = 2;
    }
    if (command.id === "toggleH1" || command.id === "toggleH2" || command.id === "toggleH3") {
      // The caret in the empty title, as a toggle made from "/" has it: details, its title, the heading.
      node = toggleHeadingSkeleton(view.state.schema, Number(command.id.slice(-1)));
      caret = 3;
    }
    if (command.id === "callout") {
      // The marker must stand alone on the quote's first line (remark-callouts), so the body is its own paragraph.
      const marker = nodes.paragraph.create(null, view.state.schema.text("[!NOTE]"));
      node = nodes.blockquote.create(null, [marker, paragraph]);
      caret = 1 + marker.nodeSize + 1;
    }
    return command.id === "divider" ? [[nodes.hr.create(), paragraph], 2] : [node, caret];
  }

  const plugin = $prose(() => new Plugin<State>({
    key,
    state: {
      init: () => ({ trigger: null, dismissed: null, index: 0, added: null }),
      apply(transaction, previous, _old, state) {
        const meta = transaction.getMeta(key) as { dismiss?: boolean; release?: boolean; index?: number } | undefined;
        const trigger = detect(state) ?? detectInline(state);
        let added = previous.added === null ? null : transaction.mapping.map(previous.added);
        if (transaction.getMeta(OPEN)) added = trigger?.pos ?? null;
        // Held only while that line's list is open: a dismissal, leaving the editor, or the caret leaving lets it go.
        if (meta?.dismiss || meta?.release || trigger?.pos !== added) added = null;
        const dismissed = meta?.dismiss && trigger ? trigger.from : !trigger ? null : previous.dismissed === null ? null : transaction.mapping.map(previous.dismissed);
        return { trigger, dismissed, added, index: meta?.index ?? (trigger?.query === previous.trigger?.query ? previous.index : 0) };
      },
    },
    // When the list `+` opened is let go with its "/" still alone on the line, the "/" goes too: nothing was written.
    appendTransaction(transactions, old, state) {
      const before = key.getState(old)?.added;
      if (before == null || key.getState(state)?.added != null) return null;
      const range = loneSlash(state, transactions.reduce((pos, transaction) => transaction.mapping.map(pos), before));
      return range ? state.tr.delete(...range).setMeta("addToHistory", false).setMeta(UNRECORDED_EDIT, true) : null;
    },
    props: {
      decorations(state) {
        const { $from, empty } = state.selection;
        if (!empty || $from.depth !== 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size) return null;
        return DecorationSet.create(state.doc, [Decoration.node($from.before(1), $from.after(1), { "data-placeholder": 'Type "/" for commands' })]);
      },
    },
    view(view) {
      const popup = document.createElement("div");
      popup.className = "kh-slash-menu";
      popup.hidden = true;
      popup.id = `kh-slash-${++sequence}`;
      popup.setAttribute("role", "listbox");
      popup.setAttribute("aria-label", "Block commands");
      document.body.appendChild(popup);
      const dom = view.dom;
      let describe: (command?: Command) => void = () => {};
      const restored = new Map<string, string | null>();
      const attrs = ["role", "aria-haspopup", "aria-autocomplete", "aria-expanded", "aria-controls", "aria-activedescendant"];
      let ownsAria = false;
      function close() {
        visible = false;
        cells = null;
        hovered = null;
        popup.hidden = true;
        if (ownsAria && dom.getAttribute("aria-controls") === popup.id) {
          for (const name of attrs) {
            const value = restored.get(name);
            if (value == null) dom.removeAttribute(name); else dom.setAttribute(name, value);
          }
        }
        restored.clear();
        ownsAria = false;
      }
      /** The list's own size, under the stylesheet's cap: measured when its rows or the window change, never on scroll. */
      let own = { width: 0, height: 0 };
      function measure() {
        popup.style.maxHeight = "";
        own = { width: popup.offsetWidth, height: popup.offsetHeight };
      }
      function position() {
        const trigger = key.getState(view.state)?.trigger;
        if (!visible || !trigger) return;
        const rect = view.coordsAtPos(trigger.from);
        const { top, maxHeight } = placeList(rect, own.height, window.innerHeight);
        popup.style.maxHeight = maxHeight === null ? "" : `${maxHeight}px`;
        popup.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - own.width - 8))}px`;
        popup.style.top = `${top}px`;
      }
      // The list's own scrolling moves nothing it is placed by; placing it again then would only cost a layout.
      const onScroll = (event: Event) => { if (!(event.target instanceof Node && popup.contains(event.target))) position(); };
      const onResize = () => { if (visible) { measure(); position(); } };
      function sync() {
        const state = key.getState(view.state);
        if (!view.editable || !view.hasFocus() || !state?.trigger || state.dismissed === state.trigger.from || view.composing) { close(); return; }
        const block = view.state.doc.nodeAt(state.trigger.item ?? state.trigger.pos)!;
        const matches = matchingCommands(state.trigger.query, block).filter(command => {
          if (command.id === "image") return !!imagePicker?.();
          return command.id !== "toc" || (!state.trigger!.inline && state.trigger!.item === null &&
            sections(view.state.doc).some(h => h.depth <= 4 && h.text));
        });
        const recent = state.trigger.query ? [] : recentCommands().filter(command => matches.includes(command));
        const grouped = sectionsOf([...recent, ...matches.filter(command => !recent.includes(command))], recent.length);
        // Columns only for a "/" alone on its line with the caret right after it (not after spaces, which the query trims):
        // there the side arrows have nothing to move over but the "/". Mid-line they are the way back into the words.
        const bare = !state.trigger.inline && view.state.selection.from === state.trigger.from + 1;
        const columns = bare && grouped.length && roomForColumns() ? columnsOf(grouped) : null;
        const laidOut = columns ?? [grouped];
        shown = laidOut.flat().flatMap(section => section.commands);
        cells = columns ? [] : null;
        const active = Math.min(state.index, shown.length - 1);
        // What scrolls (the columns, else the list) is drawn again on every change; it keeps its place, as the single
        // list did before columns, so only a row out of sight is scrolled to.
        const scroller = () => popup.querySelector<HTMLElement>(".kh-slash-columns") ?? popup;
        const kept = visible && Boolean(columns) === (popup.dataset.layout === "columns") ? scroller().scrollTop : 0;
        popup.replaceChildren();
        if (columns) popup.dataset.layout = "columns"; else delete popup.dataset.layout;
        // In columns a row is one line; its description is shown here, for the row under the pointer, else the one in force.
        const footer = columns && document.createElement("div");
        describe = command => { if (footer) footer.textContent = command?.hint ?? ""; };
        const grid = columns && popup.appendChild(document.createElement("div"));
        if (grid) { grid.className = "kh-slash-columns"; grid.setAttribute("role", "presentation"); }
        const rows: HTMLElement[] = [];
        laidOut.forEach((column, columnIndex) => {
          const parent = grid ? grid.appendChild(document.createElement("div")) : popup;
          if (grid) { parent.className = "kh-slash-column"; parent.setAttribute("role", "presentation"); }
          let slot = 0;
          for (const section of column) {
            parent.appendChild(groupHeading(section.group));
            slot++;
            for (const command of section.commands) {
              cells?.push({ column: columnIndex, slot: slot++ });
              const row = commandRow(command, `${popup.id}-${rows.length}`, rows.length === active, Boolean(columns));
              row.addEventListener("mousedown", event => { if (event.button === 0) { event.preventDefault(); choose(view, command); } });
              if (footer) row.addEventListener("mousemove", event => {
                const moved = event.clientX !== pointer.x || event.clientY !== pointer.y;
                pointer = { x: event.clientX, y: event.clientY };
                if (moved && hovered !== command) { hovered = command; describe(command); }
              });
              rows.push(parent.appendChild(row));
            }
          }
        });
        if (footer) {
          footer.className = "kh-slash-footer";
          footer.setAttribute("aria-hidden", "true");
          popup.appendChild(footer);
          describe(hovered && shown.includes(hovered) ? hovered : shown[active]);
        }
        if (!shown.length) {
          const message = document.createElement("div"); message.className = "px-3 py-2 text-body-sm text-kh-text-muted"; message.textContent = "No matching commands"; popup.appendChild(message);
        }
        popup.hidden = false;
        visible = true;
        if (!ownsAria) { for (const name of attrs) restored.set(name, dom.getAttribute(name)); ownsAria = true; }
        dom.setAttribute("role", "combobox"); dom.setAttribute("aria-haspopup", "listbox"); dom.setAttribute("aria-autocomplete", "list"); dom.setAttribute("aria-expanded", "true"); dom.setAttribute("aria-controls", popup.id);
        if (active >= 0) dom.setAttribute("aria-activedescendant", `${popup.id}-${active}`); else dom.removeAttribute("aria-activedescendant");
        measure();
        position();
        scroller().scrollTop = kept;
        rows[active]?.scrollIntoView?.({ block: "nearest" });
      }
      const keepCaret = (event: MouseEvent) => { if (event.button === 0) event.preventDefault(); };
      popup.addEventListener("mousedown", keepCaret);
      popup.addEventListener("mouseleave", () => { hovered = null; describe(shown[Math.min(key.getState(view.state)?.index ?? 0, shown.length - 1)]); });
      // Leaving the editor lets go of a list `+` opened: a lone "/" is taken back, a "/query" stays as if typed.
      const blur = () => { close(); if (key.getState(view.state)?.added != null) view.dispatch(view.state.tr.setMeta(key, { release: true })); };
      dom.addEventListener("focus", sync); dom.addEventListener("blur", blur);
      dom.addEventListener("compositionstart", close); dom.addEventListener("compositionend", sync);
      window.addEventListener("scroll", onScroll, true); window.addEventListener("resize", onResize);
      return { update: sync, destroy() {
        close(); popup.remove();
        dom.removeEventListener("focus", sync); dom.removeEventListener("blur", blur);
        dom.removeEventListener("compositionstart", close); dom.removeEventListener("compositionend", sync);
        window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", onResize);
      } };
    },
  }));
  return { plugins: [plugin], configure(ctx) {
    ctx.update(editorViewOptionsCtx, previous => ({ ...previous, handleKeyDown(view, event) {
      if (visible && view.editable && !event.isComposing && event.keyCode !== 229 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const state = key.getState(view.state)!;
        if (event.key === "Escape") { event.stopPropagation(); view.dispatch(view.state.tr.setMeta(key, { dismiss: true })); return true; }
        if (shown.length && !event.shiftKey) {
          const active = Math.min(state.index, shown.length - 1);
          if (event.key.startsWith("Arrow")) hovered = null;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { view.dispatch(view.state.tr.setMeta(key, { index: (active + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length })); return true; }
          // Only in columns, for a "/" alone on its line: the caret has nothing to move over but the "/".
          if (cells && (event.key === "ArrowRight" || event.key === "ArrowLeft")) { view.dispatch(view.state.tr.setMeta(key, { index: sideways(cells, active, event.key === "ArrowRight" ? 1 : -1) })); return true; }
          if (event.key === "Enter" || event.key === "Tab") { choose(view, shown[active]); return true; }
        }
      }
      return Boolean(previous.handleKeyDown?.(view, event));
    } }));
  } };
}
