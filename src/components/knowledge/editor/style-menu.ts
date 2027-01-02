import { computePosition, flip, offset, shift } from "@floating-ui/dom";
import { closeHistory } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { buttonClasses } from "@/components/ui/button";
import { readStored, writeStored } from "@/components/shell/use-persisted-state";
import { COLORS, STYLE_ATTRIBUTE, SYMBOLS, validStyle } from "@/shared/markdown/inline-style";
import { calloutKind } from "@/shared/markdown/remark-callouts";
import { inLocalEditor } from "./editor-location";

const recentKey = "kh.recent-text-style";
const category = (token: string) => token.split("-")[0];

function inCallout(view: EditorView) {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const quote = $from.node(depth);
    if (quote.type.name === "blockquote" && calloutKind(quote.firstChild?.firstChild?.text ?? "")) return depth;
  }
  return 0;
}

// Expand block styles to the touched textblocks. Inline styles keep links,
// marks and exact text offsets even across multiple paragraphs.
export function styleSelection(view: EditorView, token: string, replace = false) {
  const { selection, schema, doc, tr } = view.state;
  const type = schema.marks.kh_format;
  if (!type || !view.editable || !(selection instanceof TextSelection) || selection.empty) return;
  if (token && !validStyle(token)) return;
  const block = !replace && (token.startsWith("block-") || token.startsWith("icon-"));
  const depth = block ? inCallout(view) : 0;
  const from = depth ? selection.$from.start(depth) : selection.from;
  const to = depth ? selection.$from.end(depth) : selection.to;
  doc.nodesBetween(from, to, (parent, position) => {
    if (!parent.isTextblock) return;
    if (!parent.type.allowsMarkType(type) || parent.type.name === "details_summary") return false;
    parent.forEach((node, offset) => {
      if (!node.isText || node.marks.some(mark => mark.type !== type && mark.type.excludes(type))) return;
      // A callout marker must stay plain text for both renderers.
      if (!offset && calloutKind(node.text ?? "")) return;
      const start = position + 1 + offset;
      const end = start + node.nodeSize;
      if (!block && (end <= from || start >= to)) return;
      const a = block ? start : Math.max(start, from);
      const b = block ? end : Math.min(end, to);
      const previous = (type.isInSet(node.marks)?.attrs.format as string | undefined)?.split(" ") ?? [];
      const next = previous.filter(item => category(item) !== category(token));
      if (!previous.includes(token) || token !== "underline") next.push(token);
      const format = replace || !token ? token : next.join(" ");
      tr.removeMark(a, b, type);
      if (format) tr.addMark(a, b, type.create({ format }));
    });
    return false;
  });
  if (tr.docChanged) view.dispatch(closeHistory(tr));
}

export function mountStyleMenu(view: EditorView, host: HTMLElement, row: HTMLElement) {
  let copied = "";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.textContent = "A";
  trigger.className = buttonClasses({ variant: "ghost", size: "sm", className: "aria-pressed:bg-kh-bg-selected aria-pressed:text-kh-text font-semibold underline decoration-kh-primary decoration-2 underline-offset-4" });
  trigger.title = "Text style";
  trigger.setAttribute("aria-label", trigger.title);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  trigger.onmousedown = e => e.preventDefault();
  row.appendChild(trigger);
  const menu = document.createElement("div");
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", trigger.title);
  menu.className = "kh-style-menu";
  menu.hidden = true;
  host.appendChild(menu);

  const close = () => {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  };
  const finish = () => { view.focus(); close(); };
  function group(name: string) {
    const label = document.createElement("div");
    label.className = "text-caption text-kh-text-muted mt-2 mb-1";
    label.textContent = name;
    const group = document.createElement("div");
    group.className = "flex gap-1";
    menu.append(label, group);
    return group;
  }
  function button(container: HTMLElement, label: string, text: string, run: () => void) {
    const entry = document.createElement("button");
    entry.type = "button";
    entry.title = label;
    entry.setAttribute("aria-label", label);
    entry.textContent = text;
    entry.className = "kh-focus-ring";
    entry.onclick = () => { finish(); run(); };
    container.append(entry);
    return entry;
  }
  trigger.onclick = () => {
    if (!menu.hidden) return finish();
    if (!view.editable || view.state.selection.empty) return;
    menu.replaceChildren();
    const quick = group("Text style");
    button(quick, "Underline", "Underline", () => styleSelection(view, "underline")).classList.add("underline");
    button(quick, "Highlight", "Highlight", () => styleSelection(view, "tint-yellow"));
    button(quick, "Reset style", "Reset", () => styleSelection(view, ""));
    const persist = !inLocalEditor(view.dom);
    const recent = persist ? readStored("local", recentKey) : null;
    for (const [prefix, name] of [["ink", "Text color"], ["tint", "Highlight color"], ["block", "Block background"]]) {
      const colors = group(name);
      for (const color of COLORS) {
        const token = prefix + "-" + color;
        const label = name + " " + color;
        const swatch = button(colors, label, "A", () => {
          styleSelection(view, token);
          if (persist) writeStored("local", recentKey, token);
        });
        swatch.setAttribute(STYLE_ATTRIBUTE, prefix === "block" ? "tint-" + color : token);
        if (recent === token) {
          swatch.classList.add("kh-recent-color");
          swatch.title = label + " · Last used";
        }
      }
    }
    if (inCallout(view)) {
      const icons = group("Callout icon");
      for (const [name, icon] of Object.entries(SYMBOLS)) {
        button(icons, "Callout " + name, icon, () => styleSelection(view, "icon-" + name));
      }
    }
    const painter = group("Format painter");
    const current = view.state.schema.marks.kh_format?.isInSet(view.state.selection.$from.nodeAfter?.marks ?? [])?.attrs.format;
    button(painter, "Copy style", "Copy style", () => { copied = current; }).disabled = !validStyle(current);
    button(painter, "Apply style", "Apply style", () => styleSelection(view, copied, true)).disabled = !copied;
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    menu.querySelector("button")?.focus({ preventScroll: true });
    void computePosition(trigger, menu, { strategy: "fixed", placement: "bottom", middleware: [offset(6), flip(), shift({ padding: 8 })] })
      .then(({ x, y }) => Object.assign(menu.style, { left: x + "px", top: y + "px" }));
  };
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      finish();
    }
  });
  menu.addEventListener("focusout", event => {
    if (event.relatedTarget instanceof Node && !menu.contains(event.relatedTarget)) close();
  });
  return close;
}
