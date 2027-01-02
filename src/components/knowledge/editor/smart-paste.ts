import { closeHistory } from "@milkdown/kit/prose/history";
import { Fragment, Slice } from "@milkdown/kit/prose/model";
import { Plugin, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { shortDocumentId } from "@/lib/hub-paths";
import { withoutImageWidth } from "@/lib/image-sizes";
import { editorWorkspaceId, inPersonalEditor } from "./editor-location";
import { isUuid } from "@/shared/ids/uuid";
import { isImageRow } from "./image-row";
import { pastedUrl } from "./paste-url";

type Target = { workspaceId: string; sourceId: string; documentId: string; title: string; pageIcon: string | null; mention: boolean };

async function pageTarget(url: URL, signal: AbortSignal) {
  if (url.origin !== location.origin || url.username || url.password) return;
  const workspaceId = editorWorkspaceId() ?? /^\/w\/([^/]+)\//.exec(location.pathname)?.[1];
  if (!workspaceId || !isUuid(workspaceId)) return;
  const path = /^\/w\/([^/]+)\/knowledge\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
  if (path && (!path.slice(1).every(isUuid) || path[1] !== workspaceId)) return;
  if (!path && !inPersonalEditor()) return;
  const documentId = path?.[3] ?? shortDocumentId(url.pathname);
  if (!documentId) return;
  // Never request an external URL or let a pasted path choose a different endpoint.
  const response = await fetch(`/api/documents/${documentId}/peek?paste`, { cache: "no-store", signal });
  if (!response.ok) return;
  const target: Target = await response.json();
  if (target.workspaceId === workspaceId && (!path || target.sourceId === path[2]) && target.documentId === documentId) return target;
}

// Re-create just the pasted paragraph(s) using the pre-paste selection. Other
// blocks keep their positions and decorations. The original paste and this
// adjacent replacement share a history group even if the reader paused.
function replacePaste(view: EditorView, before: EditorState, desired: Transaction, time: number) {
  const { $from } = before.selection;
  const start = $from.before();
  const suffix = before.doc.content.size - $from.after();
  const end = view.state.doc.content.size - suffix;
  const replacement = desired.doc.slice(start, desired.doc.content.size - suffix);
  const tr = view.state.tr.replace(start, end, replacement);
  if (!tr.doc.eq(desired.doc)) return;
  tr.setSelection(desired.selection.getBookmark().resolve(tr.doc));
  view.dispatch(tr.setTime(time).scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
}

function showChoices(view: EditorView, before: EditorState, text: string, address: string | null, time: number, onClose: () => void) {
  const pasted = view.state;
  const { schema, tr } = before;
  const { nodes } = schema;
  const controller = new AbortController();
  const { signal } = controller;
  const panel = document.createElement("div");
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Paste options");
  panel.className = "kh-block-move-menu w-64 max-w-[calc(100vw-1rem)] overflow-y-auto";
  const heading = document.createElement("div");
  heading.textContent = "Paste as";
  heading.className = "px-3 py-1 text-caption font-medium text-kh-text-muted";
  panel.append(heading);
  document.body.append(panel);

  const close = () => { controller.abort(); panel.remove(); onClose(); };
  function place() {
    const caret = view.coordsAtPos(pasted.selection.head);
    const above = caret.bottom + 240 > window.innerHeight && caret.top > window.innerHeight / 2;
    panel.style.maxHeight = Math.max(80, (above ? caret.top : window.innerHeight - caret.bottom) - 14) + "px";
    panel.style.left = Math.max(8, Math.min(caret.left, window.innerWidth - panel.offsetWidth - 8)) + "px";
    panel.style.top = Math.max(8, above ? caret.top - panel.offsetHeight - 6 : caret.bottom + 6) + "px";
  }
  function choice(label: string, apply?: () => Transaction) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.className = "truncate";
    button.title = label;
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => {
      if (signal.aborted) return;
      close();
      if (!view.editable || view.state.doc !== pasted.doc || !view.state.selection.eq(pasted.selection)) return;
      if (apply) replacePaste(view, before, apply(), time);
      else view.dispatch(closeHistory(view.state.tr));
      view.focus();
    };
    panel.append(button);
  }

  if (address) {
    const url = new URL(address);
    const link = (label: string) => schema.text(label, [schema.marks.link.create({ href: address })]);
    let title = url.hostname;
    choice("Keep link");
    choice("Bookmark", () => tr.replaceSelectionWith(nodes.blockquote.create(null, nodes.paragraph.create(null, link(title)))));
    choice("Plain URL", () => tr.replaceSelectionWith(schema.text(address), false));
    void pageTarget(url, signal).then(target => {
      if (!target || signal.aborted || !target.title) return;
      title = [target.pageIcon, target.title].filter(Boolean).join(" ");
      choice(`Page link · ${title}`, () => tr.replaceSelectionWith(link(title), false));
      if (target.mention && !url.search && !url.hash && nodes.wiki_link) {
        choice(`Mention page · ${title}`, () => tr.replaceSelectionWith(nodes.wiki_link.create({ raw: `[[${target.title.trim()}]]` }), false));
      }
      place();
    }).catch(() => { /* The pasted link stays usable when a preview is unavailable. */ });
  } else {
    const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
    const paragraphs = () => lines.map(line => nodes.paragraph.create(null, line ? schema.text(line) : undefined));
    choice("Keep formatting");
    choice("Plain text", () => tr.replaceSelection(new Slice(Fragment.fromArray(paragraphs()), 1, 1)));
    if (lines.filter(line => line.trim()).length > 1) {
      choice("Bulleted list", () => tr.replaceSelectionWith(nodes.bullet_list.create(null,
        paragraphs().filter(p => p.textContent.trim()).map(p => nodes.list_item.create({ listType: "bullet", label: "-" }, p)))));
    }
  }
  place();
  const outside = (event: Event) => { if (!panel.contains(event.target as Node)) close(); };
  document.addEventListener("pointerdown", outside, { capture: true, signal });
  document.addEventListener("focusin", outside, { capture: true, signal });
  window.addEventListener("resize", close, { signal });
  view.dom.closest(".kh-document-pane")?.addEventListener("scroll", place, { signal });
  view.dom.addEventListener("keydown", event => {
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      panel.querySelector("button")?.focus();
      return;
    }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
    close();
    view.dispatch(closeHistory(view.state.tr));
  }, { capture: true, signal });
  panel.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
    view.focus();
  });
  return {
    close,
    update() {
      if (!view.editable || view.state.doc !== pasted.doc || !view.state.selection.eq(pasted.selection)) close();
    },
  };
}

// "Plain text" and "Bulleted list" rebuild the paste from its original
// text, which would restore any image grants or bytes removed on paste.
const filtered = new WeakSet<ClipboardEvent>();
export function suppressPasteOptions(event: ClipboardEvent) {
  filtered.add(event);
}

// Observe the normal synchronous paste path. Code, tables, nested blocks,
// selected ranges and rich HTML keep their specialized handlers.
export const smartPaste = (markdown: RegExp) => $prose(() => new Plugin({
  view(view) {
    let menu: ReturnType<typeof showChoices> | undefined;
    let disposed = false;
    function capture(event: ClipboardEvent) {
      menu?.close();
      const data = event.clipboardData;
      const before = view.state;
      const { selection } = before;
      if (!view.editable || view.composing || !data || !(selection instanceof TextSelection) || !selection.empty ||
          selection.$from.depth !== 1 || selection.$from.parent.type !== before.schema.nodes.paragraph || isImageRow(selection.$from.parent) ||
          (before.storedMarks ?? selection.$from.marks()).some(m => m.type.spec.code || m.type.name === "inlineCode")) return;
      const text = withoutImageWidth(data.getData("text/plain"));
      const address = pastedUrl(text);
      if (!address && (data.getData("text/html") || data.getData("vscode-editor-data") || text.includes("\t") ||
          (!markdown.test(text) && !text.trim().includes("\n")))) return;
      const time = Date.now();
      view.dispatch(closeHistory(before.tr));
      queueMicrotask(() => {
        if (!disposed && !filtered.has(event) && event.defaultPrevented && view.state.doc !== before.doc && view.editable) {
          menu?.close();
          menu = showChoices(view, before, text, address, time, () => { menu = undefined; });
        }
      });
    }
    view.dom.addEventListener("paste", capture, true);
    return {
      update() { menu?.update(); },
      destroy() {
        disposed = true;
        view.dom.removeEventListener("paste", capture, true);
        menu?.close();
      },
    };
  },
}));
