import { commandsCtx, type CmdKey } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import { liftListItemCommand, sinkListItemCommand, toggleEmphasisCommand, toggleInlineCodeCommand, toggleStrongCommand } from "@milkdown/kit/preset/commonmark";
import { toggleStrikethroughCommand } from "@milkdown/kit/preset/gfm";
import { redoDepth, undoDepth } from "@milkdown/kit/prose/history";
import { liftListItem, sinkListItem } from "@milkdown/kit/prose/schema-list";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { Bold, Code, IndentDecrease, IndentIncrease, Italic, KeyboardOff, List, ListOrdered, ListTodo, Redo2, Slash, Strikethrough, Undo2, type LucideIcon } from "lucide-react";
import { usesTouch } from "./block-gutter";
import { listKindAt, toggleList } from "./notion-keys";
import { markActive } from "./selection-toolbar";
import { canOpenBlockListAtCaret, glyph, openBlockListAtCaret } from "./slash-commands";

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
};

// A command's key exists once Milkdown has loaded its plugin, so it is read at the press, not here.
const call = (command: { key: CmdKey<unknown> }) => (ctx: Ctx) => { ctx.get(commandsCtx).call(command.key); };
const list = (kind: "bullet" | "ordered" | "task"): Pick<Button, "run" | "pressed"> => ({
  run: (_ctx, view) => { toggleList(kind)(view.state, view.dispatch, view); },
  pressed: (view) => listKindAt(view.state) === kind,
});

const BUTTONS: (Button | "separator")[] = [
  { label: "Block commands", Icon: Slash, run: (_ctx, view) => { openBlockListAtCaret(view); }, disabled: (view) => !canOpenBlockListAtCaret(view.state) },
  "separator",
  { label: "Bold", Icon: Bold, run: call(toggleStrongCommand), pressed: (view) => markActive(view, "strong") },
  { label: "Italic", Icon: Italic, run: call(toggleEmphasisCommand), pressed: (view) => markActive(view, "emphasis") },
  { label: "Strikethrough", Icon: Strikethrough, run: call(toggleStrikethroughCommand), pressed: (view) => markActive(view, "strike_through") },
  { label: "Inline code", Icon: Code, run: call(toggleInlineCodeCommand), pressed: (view) => markActive(view, "inlineCode") },
  "separator",
  { label: "Bulleted list", Icon: List, ...list("bullet") },
  { label: "Numbered list", Icon: ListOrdered, ...list("ordered") },
  { label: "To-do list", Icon: ListTodo, ...list("task") },
  { label: "Outdent", Icon: IndentDecrease, run: call(liftListItemCommand), disabled: (view) => !liftListItem(view.state.schema.nodes.list_item)(view.state) },
  { label: "Indent", Icon: IndentIncrease, run: call(sinkListItemCommand), disabled: (view) => !sinkListItem(view.state.schema.nodes.list_item)(view.state) },
  "separator",
  { label: "Undo", Icon: Undo2, run: call(undoCommand), disabled: (view) => undoDepth(view.state) === 0 },
  { label: "Redo", Icon: Redo2, run: call(redoCommand), disabled: (view) => redoDepth(view.state) === 0 },
  "separator",
  { label: "Hide keyboard", Icon: KeyboardOff, run: (_ctx, view) => { (view.dom as HTMLElement).blur(); } },
];

/** The nearest ancestor of `element` that scrolls vertically, or the page's scroller. */
function scroller(element: HTMLElement): Element | null {
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement;
}

export const mobileFormatBar = $prose((ctx) => new Plugin({
  key: new PluginKey("khMobileFormatBar"),
  view(view) {
    const bar = document.createElement("div");
    bar.className = "kh-format-bar";
    bar.hidden = true;
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Text formatting");
    const pressers: { item: Button; button: HTMLButtonElement }[] = [];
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
        item.run(ctx, view);
        if (item.label !== "Hide keyboard" && !view.hasFocus()) view.focus();
        sync();
      });
      bar.append(button);
      pressers.push({ item, button });
    }
    // A tap must leave the keyboard up and the selection where it is: nothing on the bar takes focus from the text.
    const keep = (event: Event) => { if (!(event instanceof MouseEvent) || event.button === 0) event.preventDefault(); };
    bar.addEventListener("pointerdown", keep);
    bar.addEventListener("mousedown", keep);
    document.body.append(bar);

    const dom = view.dom as HTMLElement;
    let frame = 0;
    const shouldShow = () => usesTouch() && view.editable && (view.hasFocus() || bar.contains(document.activeElement));
    function place() {
      if (bar.hidden) return;
      const viewport = window.visualViewport;
      const top = formatBarTop(viewport ? { height: viewport.height, offsetTop: viewport.offsetTop } : { height: window.innerHeight, offsetTop: 0 }, bar.offsetHeight);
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
          button.disabled = item.disabled?.(view) ?? false;
        }
      }
      if (show === !bar.hidden) { if (show) schedule(); return; }
      bar.hidden = !show;
      if (show) dom.setAttribute("data-format-bar", "");
      else { dom.removeAttribute("data-format-bar"); cancelAnimationFrame(frame); }
      if (show) schedule();
    }
    // Focus leaving the text for the bar itself (a hardware Tab) keeps it; anywhere else hides it.
    const blur = (event: FocusEvent) => { if (event.relatedTarget instanceof Node && bar.contains(event.relatedTarget)) return; sync(); };
    const barBlur = (event: FocusEvent) => { if (event.relatedTarget instanceof Node && (bar.contains(event.relatedTarget) || dom.contains(event.relatedTarget))) return; queueMicrotask(sync); };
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
        dom.removeEventListener("focus", sync);
        dom.removeEventListener("blur", blur);
        window.visualViewport?.removeEventListener("resize", schedule);
        window.visualViewport?.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        dom.removeAttribute("data-format-bar");
        bar.removeEventListener("focusout", barBlur);
        bar.remove();
      },
    };
  },
}));
