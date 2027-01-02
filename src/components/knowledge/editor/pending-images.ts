import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode, ResolvedPos } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import type { ImagePlace } from "@/lib/note-images";
import { UPLOAD_SLOT } from "../not-text";
import { acceptsImage } from "./image-insertion";

type Anchor = { order: number; pos: number; element: HTMLElement };
type Pending = { anchors: readonly Anchor[]; cards: DecorationSet };
/** `remove` beside an inserted image: that image took this place. `opened`: and a paragraph opened there for it. */
type Change = { add?: readonly Anchor[]; remove?: number; opened?: number };

const key = new PluginKey<Pending>("kh-pending-images");
const nothing: Pending = { anchors: [], cards: DecorationSet.empty };

/** Moving a block, or making it another kind, deletes it and writes the very same content elsewhere. */
function carried(doc: ProseNode, { parent, parentOffset }: ResolvedPos): number | null {
  let start: number | null = null;
  doc.descendants((node, pos) => {
    if (node === parent || (node.isTextblock && node.content.size > 0 && node.content === parent.content)) start ??= pos + 1;
    return start === null;
  });
  return start === null ? null : start + parentOffset;
}

/** Where a place is after an edit, or null when the text it stood in is gone. */
function follow({ before, doc, mapping }: Transaction, pos: number, assoc: 1 | -1): number | null {
  const at = before.resolve(pos);
  const mapped = mapping.mapResult(pos, assoc);
  // Writing over all the words of a block deletes up to its two edges, and `deletedAcross` is false for a place at
  // either of them. Only deleting them leaves the block, and the card in it. A block without words holds images, and
  // giving one of those another size or description replaces it with itself.
  const overwritten = at.parent.textContent !== "" && mapping.mapResult(at.start()).deleted && mapping.mapResult(at.end(), -1).deleted
    && mapping.map(at.start(), -1) < mapping.map(at.end());
  const next = mapped.deletedAcross || overwritten ? carried(doc, at) : mapped.pos;
  return next !== null && acceptsImage(doc.resolve(next)) ? next : null;
}

/**
 * The places in the text that wait for an image, each with an element for its card. They are widget decorations, so the
 * document, its history and its Markdown never hold one (image upload design, "The card").
 */
export function pendingImages(locate: (doc: ProseNode, pos: number, markdown: string) => number) {
  let order = 0;
  // Kept outside the editor's state too: replacing the whole document starts a new state, which knows of none.
  const live = new Map<number, ImagePlace>();

  function lose(gone: number) {
    const place = live.get(gone);
    live.delete(gone);
    // The holder may want to change the document or the page, and this can be in the middle of an update of both.
    queueMicrotask(() => place?.onLost?.());
  }
  function sweep({ state }: EditorView) {
    if (!live.size) return;
    const standing = key.getState(state)!.anchors;
    for (const known of live.keys()) if (!standing.some(anchor => anchor.order === known)) lose(known);
  }

  const plugin = $prose(() => new Plugin<Pending>({
    key,
    state: {
      init: () => nothing,
      apply(transaction, pending) {
        const change = transaction.getMeta(key) as Change | undefined;
        if (!change && !(transaction.docChanged && pending.anchors.length)) return pending;
        const anchors = pending.anchors.filter(anchor => anchor.order !== change?.remove).flatMap(anchor => {
          // Text written at a card goes behind it, and so does an image that is no upload. An image that takes a place
          // stands before the cards of those chosen after it.
          const behind = change?.remove !== undefined && anchor.order > change.remove;
          // The others that wait under a row of pictures go into the paragraph the first image opened there.
          if (anchor.pos === change?.opened) return { ...anchor, pos: anchor.pos + (behind ? 2 : 1) };
          const pos = follow(transaction, anchor.pos, behind ? 1 : -1);
          return pos === null ? [] : { ...anchor, pos };
        }).concat(change?.add ?? []);
        if (!anchors.length) return nothing;
        return { anchors, cards: DecorationSet.create(transaction.doc, anchors.map(({ order, pos, element }) => Decoration.widget(pos, element, {
          key: "kh-upload-" + order,
          // Cards at one position stand in the order they were chosen, and all before the caret.
          side: order - 1_000_000,
          marks: [],
          ignoreSelection: true,
          stopEvent: () => true,
        }))) };
      },
    },
    props: { decorations: state => key.getState(state)?.cards },
    view(view) {
      sweep(view);
      return { update: sweep };
    },
  }));

  function claim(view: EditorView, pos: number, count: number, takeCaret: boolean): ImagePlace[] {
    const added: Anchor[] = [];
    const places = Array.from({ length: count }, () => {
      const mine = ++order;
      const element = view.dom.ownerDocument.createElement("span");
      element.className = UPLOAD_SLOT;
      const current = () => view.isDestroyed ? undefined : key.getState(view.state)?.anchors.find(anchor => anchor.order === mine);
      /**
       * Takes the card at `pos` away. The focus on one of its buttons would go with it, so the text gets it. Escape, the
       * way out of the text, leaves the whole block selected, and the next key would replace it.
       */
      function remove(tr: Transaction, pos: number, opened?: number) {
        const focused = element.contains(element.ownerDocument.activeElement);
        if (focused && !(tr.selection instanceof TextSelection)) tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(pos)), -1));
        view.dispatch(tr.setMeta(key, { remove: mine, opened } satisfies Change));
        if (focused) view.focus();
      }
      const place: ImagePlace = {
        element,
        insert({ url, alt }) {
          const anchor = current();
          if (!anchor || !view.editable) return false;
          const { doc, schema, selection, tr } = view.state;
          live.delete(mine);
          tr.insert(anchor.pos, schema.nodes.image.create({ src: url, alt, title: "" }));
          // Under a row of pictures there is no text to stand in: the image opens a paragraph, and the caret, which had
          // to wait at the row, goes behind it there.
          const $at = doc.resolve(anchor.pos);
          const opened = $at.parent.inlineContent ? undefined : anchor.pos;
          const waiting = opened === undefined ? selection.empty && selection.from === anchor.pos : selection.$to.parent === $at.nodeBefore;
          if (waiting && opened !== undefined) tr.setSelection(TextSelection.create(tr.doc, opened + 2));
          // Keep a caret that waits behind the card in view. One that has moved on is left alone.
          const card = element.getBoundingClientRect();
          if (waiting && card.bottom > 0 && card.top < window.innerHeight) tr.scrollIntoView();
          // One undo takes back this image, and none of the typing before or after it.
          remove(closeHistory(tr), anchor.pos, opened);
          view.dispatch(closeHistory(view.state.tr));
          return true;
        },
        release() {
          live.delete(mine);
          const anchor = current();
          if (anchor) remove(view.state.tr.setMeta("addToHistory", false), anchor.pos);
        },
        inSource(markdown) {
          const anchor = current();
          return anchor ? { markdown, offset: locate(view.state.doc, anchor.pos, markdown) } : null;
        },
      };
      live.set(mine, place);
      added.push({ order: mine, pos, element });
      return place;
    });
    const tr = view.state.tr.setMeta(key, { add: added } satisfies Change).setMeta("addToHistory", false);
    if (takeCaret) tr.setSelection(Selection.near(tr.doc.resolve(pos), -1)).scrollIntoView();
    view.dispatch(tr);
    if (takeCaret) view.focus();
    return places;
  }

  return { plugin, claim, loseAll: () => [...live.keys()].forEach(lose) };
}
