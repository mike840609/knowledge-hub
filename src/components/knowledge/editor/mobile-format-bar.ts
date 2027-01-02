import { commandsCtx, type CmdKey } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import { liftListItemCommand, sinkListItemCommand, toggleEmphasisCommand, toggleInlineCodeCommand, toggleStrongCommand } from "@milkdown/kit/preset/commonmark";
import { toggleStrikethroughCommand } from "@milkdown/kit/preset/gfm";
import { redoDepth, undoDepth } from "@milkdown/kit/prose/history";
import { liftListItem, sinkListItem } from "@milkdown/kit/prose/schema-list";
import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { setBlockType } from "@milkdown/kit/prose/commands";
import { readStored, writeStored } from "@/components/shell/use-persisted-state";
import { ChevronLeft, Ellipsis, Heading2, ImagePlus, Link2, Pin, Bold, Code, GripVertical, IndentDecrease, IndentIncrease, Italic, KeyboardOff, List, ListOrdered, ListTodo, Redo2, Slash, Strikethrough, Undo2, type LucideIcon } from "lucide-react";
import { usesTouch } from "../use-touch";
import { imagePlaceAt, selectedImage } from "./image-insertion";
import { listKindAt, toggleList } from "./notion-keys";
import { markActive, canEditSelectedLink } from "./selection-toolbar";
import { canOpenBlockListAtCaret, glyph, openBlockListAtCaret } from "./slash-commands";
import { typingCode } from "./typing-code";

/**
 * The formatting bar above a phone's keyboard (`docs/superpowers/specs/2026-12-05-mobile-format-bar-design.md`).
 * Every button runs a command the editor already runs for a key, the selection toolbar or the `/` list.
 */


/** The visual viewport's box, or the window's where there is none. */
export type ViewportBox = { height: number; offsetTop: number };

/** The bar's top, in the layout viewport's client coordinates: flush with the visual viewport's bottom (decision 2). */
export function formatBarTop(viewport: ViewportBox, barHeight: number): number {
  return Math.max(viewport.offsetTop, viewport.offsetTop + viewport.height - barHeight);
}

/** How far the caret, kept `gap` px clear, reaches below the bar's top: what to scroll by, or 0 (decision 3). */
export function caretClearance(caretBottom: number, barTop: number, gap = 8): number {
  return Math.max(0, Math.ceil(caretBottom + gap - barTop));
}

type Button = {
  label: string;
  Icon: LucideIcon;
  run: (ctx: Ctx, view: EditorView) => void;
  pressed?: (view: EditorView) => boolean;
  disabled?: (view: EditorView) => boolean;
  /** The press leaves the text without focus on purpose: Block actions hands it to its menu, Insert image to the phone's picker, Hide keyboard puts it away. */
  noRefocus?: boolean;
};

// A command's key exists once Milkdown has loaded its plugin, so it is read at the press, not here.
const call = (command: { key: CmdKey<unknown> }) => (ctx: Ctx) => { ctx.get(commandsCtx).call(command.key); };
/**
 * Milkdown's toggle runs `toggleMark`'s command with a range, which does nothing at a caret. At a caret the mark is
 * stored instead, as Bold and Italic do. Unlike theirs, `inlineCode` is not `inclusive`: a caret at the end of code
 * text carries no mark, so one stored mark would make only the first typed character code. The plugin's state holds the mode
 * until the caret is moved or leaves the line, and `appendTransaction` stores the mark again after each edit.
 */
/** Whether the schema lets the caret's block carry the mark: not a code block, say, where the button would press and mark nothing. */
const inlineCodeAllowed = (view: EditorView) => { const type = view.state.schema.marks.inlineCode; return Boolean(type) && view.state.selection.$from.parent.type.allowsMarkType(type); };
function inlineCode(ctx: Ctx, view: EditorView) {
  const type = view.state.schema.marks.inlineCode;
  if (!type || !inlineCodeAllowed(view)) return;
  if (!view.state.selection.empty) { call(toggleInlineCodeCommand)(ctx); return; }
  const on = markActive(view, "inlineCode");
  view.dispatch((on ? view.state.tr.removeStoredMark(type) : view.state.tr.addStoredMark(type.create())).setMeta(typingCode, !on));
}
const list = (kind: "bullet" | "ordered" | "task"): Pick<Button, "run" | "pressed"> => ({
  run: (_ctx, view) => { toggleList(kind)(view.state, view.dispatch, view); },
  pressed: (view) => listKindAt(view.state) === kind,
});

function heading(view: EditorView) {
  const { schema, selection } = view.state;
  const active = selection.$from.parent.type === schema.nodes.heading && selection.$from.parent.attrs.level === 2;
  return active ? setBlockType(schema.nodes.paragraph) : setBlockType(schema.nodes.heading, { level: 2 });
}

// Two rows at 320px leave room for ten frequent commands, a pin, Hide keyboard and More.
const frequent = new Set(["Block commands", "Block actions", "Bold", "Italic", "Heading 2", "Link", "Insert image", "Bulleted list", "To-do list", "Undo"]);

const BUTTONS: (Button | "separator")[] = [
  { label: "Block commands", Icon: Slash, run: (_ctx, view) => { openBlockListAtCaret(view); }, disabled: (view) => !canOpenBlockListAtCaret(view.state) },
  // The fixed gutter is hidden on touch (it covered the first characters); this is its menu, at a 44px target.
  { label: "Block actions", Icon: GripVertical, noRefocus: true, run: (_ctx, view) => { view.dom.dispatchEvent(new CustomEvent("kh:block-actions")); } },
  "separator",
  { label: "Bold", Icon: Bold, run: call(toggleStrongCommand), pressed: (view) => markActive(view, "strong") },
  { label: "Italic", Icon: Italic, run: call(toggleEmphasisCommand), pressed: (view) => markActive(view, "emphasis") },
  { label: "Strikethrough", Icon: Strikethrough, run: call(toggleStrikethroughCommand), pressed: (view) => markActive(view, "strike_through") },
  { label: "Inline code", Icon: Code, run: inlineCode, pressed: (view) => markActive(view, "inlineCode"), disabled: (view) => !inlineCodeAllowed(view) },
  "separator",
  { label: "Heading 2", Icon: Heading2, run: (_ctx, view) => { heading(view)(view.state, view.dispatch); },
    pressed: view => view.state.selection.$from.parent.type.name === "heading" && view.state.selection.$from.parent.attrs.level === 2,
    disabled: view => !heading(view)(view.state) },
  { label: "Link", Icon: Link2, noRefocus: true, run: (_ctx, view) => { view.dom.dispatchEvent(new Event("kh:edit-link")); },
    disabled: view => !canEditSelectedLink(view) },
  // The page that holds the editor uploads pictures. It opens the picker within this press, as a browser asks for.
  { label: "Insert image", Icon: ImagePlus, noRefocus: true, run: (_ctx, view) => { view.dom.dispatchEvent(new Event("kh:insert-image", { bubbles: true })); },
    disabled: view => !imagePlaceAt(view.state.selection.$to) },
  { label: "Bulleted list", Icon: List, ...list("bullet") },
  { label: "Numbered list", Icon: ListOrdered, ...list("ordered") },
  { label: "To-do list", Icon: ListTodo, ...list("task") },
  { label: "Outdent", Icon: IndentDecrease, run: call(liftListItemCommand), disabled: (view) => !liftListItem(view.state.schema.nodes.list_item)(view.state) },
  { label: "Indent", Icon: IndentIncrease, run: call(sinkListItemCommand), disabled: (view) => !sinkListItem(view.state.schema.nodes.list_item)(view.state) },
  "separator",
  { label: "Undo", Icon: Undo2, run: call(undoCommand), disabled: (view) => undoDepth(view.state) === 0 },
  { label: "Redo", Icon: Redo2, run: call(redoCommand), disabled: (view) => redoDepth(view.state) === 0 },
  "separator",
  { label: "Pin shortcut", Icon: Pin, run: () => {} },
  { label: "Hide keyboard", Icon: KeyboardOff, noRefocus: true, run: (_ctx, view) => {
    // The keyboard belongs to the text: blur the text itself, wherever a hardware Tab has since left the focus (this
    // bar's button, a control a node view drew in the text), so the keyboard goes and the bar is left with nothing.
    view.dom.blur();
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== view.dom) active.blur();
  } },
];

/** The nearest ancestor of `element` that scrolls vertically, or the page's scroller. */
export function scroller(element: HTMLElement): Element | null {
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement;
}

export const mobileFormatBar = $prose((ctx) => new Plugin({
  key: typingCode,
  state: {
    init: () => false,
    apply: (tr, on, before, after) => {
      const meta = tr.getMeta(typingCode) as boolean | undefined;
      if (meta !== undefined) return meta;
      // Undo and Redo put back a document the mode was not typed into.
      if (tr.getMeta("history$")) return false;
      if (!on || !after.selection.empty) return false;
      // Typing keeps the mode; a moved caret, or an edit that leaves the line (Enter), ends it.
      return tr.docChanged ? before.selection.$from.start() === after.selection.$from.start() : before.selection.eq(after.selection);
    },
  },
  appendTransaction: (transactions, _before, after) => {
    const type = after.schema.marks.inlineCode;
    if (!type || !typingCode.getState(after) || !transactions.some((tr) => tr.docChanged) || type.isInSet(after.storedMarks ?? [])) return null;
    return after.tr.addStoredMark(type.create());
  },
  view(view) {
    const bar = document.createElement("div");
    bar.className = "kh-format-bar";
    bar.hidden = true;
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Text formatting");
    const pressers: { item: Button; button: HTMLButtonElement }[] = [];
    const pinKey = "kh:format-bar:pin";
    let pinned = readStored("local", pinKey);
    const narrow = window.matchMedia?.("(max-width: 403px)");
    let expanded = false;
    const more = document.createElement("button");
    more.type = "button";
    more.className = "kh-format-bar-button";
    more.title = "More formatting";
    more.setAttribute("aria-label", more.title);
    const moreIcon = glyph(Ellipsis, "size-5 shrink-0");
    const backIcon = glyph(ChevronLeft, "size-5 shrink-0");
    more.addEventListener("click", () => {
      expanded = !expanded;
      layout();
      sync();
    });
    let choosing = false;
    const hint = document.createElement("span");
    hint.className = "absolute bottom-full left-1 rounded-md border border-kh-border bg-kh-bg-raised px-2 py-1 text-caption";
    hint.setAttribute("role", "status");
    hint.textContent = "Tap a tool to pin or unpin";
    hint.hidden = true;
    bar.append(hint);
    function layout() {
      const compact = !!narrow?.matches;
      if (!compact) expanded = false;
      if (compact && !more.parentElement) bar.append(more);
      if (!compact) more.remove();
      more.setAttribute("aria-expanded", String(expanded));
      more.replaceChildren(expanded ? backIcon : moreIcon);
      more.title = expanded ? "Back to common tools" : "More formatting";
      for (const { item, button } of pressers) {
        const primary = frequent.has(item.label) || item.label === pinned;
        button.hidden = compact && item.label !== "Hide keyboard" && primary === expanded;
      }
    }
    function arrange(pin: string | null) {
      pinned = pin;
      expanded = false;
      layout();
      pressers.sort((a, b) => (a.item.label === pin ? -1 : BUTTONS.indexOf(a.item)) - (b.item.label === pin ? -1 : BUTTONS.indexOf(b.item)));
      for (const entry of pressers) entry.button.style.order = entry.item.label === pin ? "-1" : "";
      bar.scrollLeft = 0;
    }
    for (const item of BUTTONS) {
      if (item === "separator") {
        const rule = document.createElement("div");
        rule.setAttribute("role", "separator");
        rule.setAttribute("aria-orientation", "vertical");
        rule.className = "kh-format-bar-separator";
        bar.append(rule);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "kh-format-bar-button";
      button.title = item.label;
      button.setAttribute("aria-label", item.label);
      if (item.pressed) button.setAttribute("aria-pressed", "false");
      button.append(glyph(item.Icon, "size-5 shrink-0"));
      button.addEventListener("click", () => {
        if (!view.editable || button.disabled) return;
        if (item.label === "Pin shortcut" || choosing) {
          if (choosing && item.label !== "Pin shortcut") {
            const pin = readStored("local", pinKey) === item.label ? "" : item.label;
            writeStored("local", pinKey, pin);
            if (button === document.activeElement) view.focus();
            arrange(pin);
          }
          choosing = !choosing;
          hint.hidden = !choosing;
          bar.scrollLeft = 0;
          sync();
          return;
        }
        item.run(ctx, view);
        // Block actions hands the focus to its menu and Hide keyboard puts it away; a press that finds it elsewhere returns it.
        if (!item.noRefocus && !view.hasFocus() && !bar.contains(document.activeElement)) view.focus();
        sync();
      });
      bar.append(button);
      pressers.push({ item, button });
    }
    arrange(pinned);
    // One tab stop (roving tabindex) and Left/Right/Home/End inside it, as a toolbar does; Escape returns to the text.
    // Disabled buttons cannot be focused, so they are skipped, and the stop moves off one that becomes disabled.
    const enabled = () => {
      const buttons = pressers.map(({ button }) => button).filter(button => !button.disabled && !button.hidden);
      if (more.parentElement) buttons.push(more);
      return buttons;
    };
    let stop: HTMLButtonElement | undefined;
    function roving(focus?: HTMLButtonElement) {
      const buttons = enabled();
      stop = focus && buttons.includes(focus) ? focus : stop && buttons.includes(stop) ? stop : buttons[0];
      more.tabIndex = more === stop ? 0 : -1;
      for (const { button } of pressers) button.tabIndex = button === stop ? 0 : -1;
    }
    bar.addEventListener("focusin", (event) => { if (event.target instanceof HTMLButtonElement) roving(event.target); });
    bar.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        choosing = false;
        hint.hidden = true;
        expanded = false;
        layout();
        view.focus();
        sync();
        return;
      }
      const buttons = enabled();
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (at < 0) return;
      const next = event.key === "ArrowRight" ? (at + 1) % buttons.length : event.key === "ArrowLeft" ? (at - 1 + buttons.length) % buttons.length : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      buttons[next].focus();
    });
    // A tap must leave the keyboard up and the selection where it is: nothing on the bar takes focus from the text.
    const keep = (event: Event) => { if (!(event instanceof MouseEvent) || event.button === 0) event.preventDefault(); };
    bar.addEventListener("pointerdown", keep);
    bar.addEventListener("mousedown", keep);
    document.body.append(bar);

    const dom = view.dom as HTMLElement;
    let frame = 0;
    const shouldShow = () => usesTouch() && view.editable && !selectedImage(view.state.selection) && (view.hasFocus() || bar.contains(document.activeElement));
    function place() {
      if (bar.hidden) return;
      // The bar wraps when the phone is too narrow for its controls, so its height is read, not assumed;
      // the editor keeps the same room at the end of the text so the caret can always clear it.
      const height = bar.offsetHeight;
      dom.style.setProperty("--kh-format-bar-height", `${height}px`);
      const viewport = window.visualViewport;
      const top = formatBarTop(viewport ? { height: viewport.height, offsetTop: viewport.offsetTop } : { height: window.innerHeight, offsetTop: 0 }, height);
      bar.style.top = `${top}px`;
      if (!view.hasFocus()) return;
      let caretBottom: number;
      try { caretBottom = view.coordsAtPos(view.state.selection.head).bottom; } catch { return; }
      const by = caretClearance(caretBottom, top);
      if (by > 0) scroller(dom)?.scrollBy(0, by);
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    function sync() {
      const show = shouldShow();
      if (show) {
        for (const { item, button } of pressers) {
          if (item.pressed) button.setAttribute("aria-pressed", String(item.pressed(view)));
          if (item.label === "Pin shortcut") button.setAttribute("aria-pressed", String(choosing));
          const disabled = !choosing && (item.disabled?.(view) ?? false);
          // A focused button that is about to be disabled hands its focus back to the text, so the bar is not lost with it.
          if (disabled && button === document.activeElement) view.focus();
          button.disabled = disabled;
        }
        roving();
      }
      if (show === !bar.hidden) { if (show) schedule(); return; }
      bar.hidden = !show;
      if (show) {
        dom.setAttribute("data-format-bar", "");
        // Placed before it is shown: the selection toolbar keeps clear of the bar by its top, so that top must exist
        // in the same update, not a frame later.
        place();
        schedule();
      } else {
        choosing = false;
        hint.hidden = true;
        expanded = false;
        layout();
        dom.removeAttribute("data-format-bar");
        // The room the bar asked for goes with it, so the text is not left short of space it cannot use.
        dom.style.removeProperty("--kh-format-bar-height");
        cancelAnimationFrame(frame);
      }
    }
    // Focus leaving the text for the bar itself (a hardware Tab) keeps it; anywhere else hides it.
    const blur = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && bar.contains(event.relatedTarget)) return;
      // The keyboard is going: the mode does not wait at the same caret for the next focus.
      const code = view.state.schema.marks.inlineCode;
      if (code && typingCode.getState(view.state)) view.dispatch(view.state.tr.removeStoredMark(code).setMeta(typingCode, false));
      sync();
    };
    const barBlur = (event: FocusEvent) => { if (event.relatedTarget instanceof Node && (bar.contains(event.relatedTarget) || dom.contains(event.relatedTarget))) return; queueMicrotask(sync); };
    const resize = () => {
      if (bar.contains(document.activeElement)) view.focus();
      layout();
      sync();
    };
    narrow?.addEventListener?.("change", resize);
    dom.addEventListener("focus", sync);
    dom.addEventListener("blur", blur);
    bar.addEventListener("focusout", barBlur);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    sync();
    return {
      // Every update: a stored mark, the history's depth or `editable` can change without the selection moving.
      update: sync,
      destroy: () => {
        cancelAnimationFrame(frame);
        narrow?.removeEventListener?.("change", resize);
        dom.removeEventListener("focus", sync);
        dom.removeEventListener("blur", blur);
        window.visualViewport?.removeEventListener("resize", schedule);
        window.visualViewport?.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        choosing = false;
        hint.hidden = true;
        dom.removeAttribute("data-format-bar");
        dom.style.removeProperty("--kh-format-bar-height");
        bar.removeEventListener("focusout", barBlur);
        bar.remove();
      },
    };
  },
}));
