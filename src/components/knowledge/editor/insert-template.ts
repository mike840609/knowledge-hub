import { editorViewCtx, parserCtx } from "@milkdown/kit/core";
import { closeHistory } from "@milkdown/kit/prose/history";
import { Selection } from "@milkdown/kit/prose/state";
import type { MarkdownEditor } from "./editor-core";

/** Use an ordinary edit so autosave, recovery and undo see the same change. */
export function insertTemplate(editor: MarkdownEditor, markdown: string) {
  return editor.action(ctx => {
    const view = ctx.get(editorViewCtx);
    const { doc } = view.state;
    if (!view.editable || doc.childCount !== 1 || doc.firstChild?.type.name !== "paragraph" || doc.firstChild.content.size) return false;
    const parsed = ctx.get(parserCtx)(markdown);
    if (!parsed || typeof parsed === "string" || !parsed.content.size) return false;
    const tr = closeHistory(view.state.tr).replaceWith(0, doc.content.size, parsed.content);
    view.dispatch(tr.setSelection(Selection.atStart(tr.doc)).scrollIntoView());
    view.dispatch(closeHistory(view.state.tr));
    view.focus();
    return true;
  });
}
