import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { HeadingSlugger } from "@/shared/markdown/heading-slug";
import { headingText } from "./block-actions";

/**
 * Every heading holds the anchor the reader gives it, in the `id` its node has anyway. In place of Milkdown's own
 * plugin, which wrote another rule's id there and left ours to a decoration on each heading: ProseMirror goes through
 * every decoration of a page for every block at every key, so a page of thousands of headings was slow to type in
 * (operation gaps design, part 4). The id is no part of the Markdown and no step of undo's.
 */
export const headingIds = $prose(() => new Plugin({
  key: new PluginKey("khHeadingIds"),
  view(view: EditorView) {
    let done: ProseNode | null = null;
    const sync = () => {
      // A heading whose id changes is drawn again, which would end a composition in it; the update after it comes here.
      if (view.composing || view.state.doc === done) return;
      done = view.state.doc;
      const tr = view.state.tr.setMeta("addToHistory", false);
      const slugger = new HeadingSlugger();
      done.descendants((node, pos) => {
        if (node.type.name === "heading") {
          const text = headingText(node);
          const id = slugger.slug(text);
          // One just made with `# ` waits for its words: any change here would forget the rule that Backspace takes back.
          if (node.attrs.id !== id && (text.trim() || node.attrs.id)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, id });
        }
        return !node.isTextblock;
      });
      if (tr.docChanged) view.dispatch(tr);
    };
    sync();
    return { update: sync };
  },
}));
