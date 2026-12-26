import { documentPath } from "@/lib/hub-paths";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { ToastRequest } from "@/components/ui/toast";
import { serializerCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { Fragment, type Node as PMNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { buttonClasses } from "@/components/ui/button";
import { fieldClasses } from "@/components/ui/field";
import { governanceFailure, governanceRequest } from "@/components/workspaces/governance-error";
import type { LinkTargetsView, LinkTargetView } from "@/modules/knowledge/application/knowledge-link-service";
import type { EditorBlock } from "./block-actions";
import { clipboardSlice, setBlockRange } from "./block-range";
import { deleteBlocks, pasteOverBlocks } from "./block-sequence";

type Action = "Copy" | "Move" | "Turn into page";
type Destination = Pick<LinkTargetView, "title" | "documentId" | "sourceId">;
type Page = Destination & { markdown: string; revisionId: string; workspaceId: string; editHref: string | null };
type Origin = { workspaceId: string; documentId: string };

export type TransferHost = {
  notify: (toast: ToastRequest) => void;
  saveSource: (markdown: string) => Promise<string>;
  sourceCurrent: (revisionId: string) => boolean;
};
type Append = { before: Page; revisionId: string };

export { blockOrigin } from "./editor-location";

// A copy (including a second copy to the same page) must never capture another block's anchor.
function withoutAnchors(node: PMNode): PMNode {
  if (node.isLeaf && !node.attrs.blockId) return node;
  const attrs = node.attrs.blockId ? { ...node.attrs, blockId: null } : node.attrs;
  return node.type.create(attrs, node.content.content.map(withoutAnchors), node.marks);
}

async function writeDestination(origin: Origin, destination: Destination | string, markdown: string): Promise<{ page: Destination; append?: Append }> {
  if (typeof destination === "string") {
    const created = await governanceRequest<Destination>(`/api/workspaces/${origin.workspaceId}/documents`, "POST", { title: destination, markdown });
    if (!created?.documentId || !created.sourceId) throw new Error();
    return { page: { ...created, title: destination } };
  }
  const url = `/api/documents/${destination.documentId}`;
  const page = await governanceRequest<Page>(url + "/peek");
  if (!page.revisionId || typeof page.markdown !== "string" || !page.editHref || page.workspaceId !== origin.workspaceId || page.documentId === origin.documentId ||
      page.documentId !== destination.documentId || page.sourceId !== destination.sourceId || page.title !== destination.title) {
    throw new Error("This page changed or is read-only. Choose another page.");
  }
  // Append only to the revision we read. The normal authoring endpoint rechecks
  // the lock, permission, lifecycle and version and carries over the metadata.
  const result = await governanceRequest<{ revisionId: string; changed: boolean }>(url, "PATCH", {
    expectedCurrentRevisionId: page.revisionId,
    title: page.title,
    markdown: page.markdown ? page.markdown + "\n\n" + markdown : markdown,
  });
  // A concurrent identical PATCH can be acknowledged as a no-op. Never
  // claim (or later undo) another writer's append.
  if (!result?.revisionId || result.changed === false || result.revisionId === page.revisionId) throw new Error();
  return { page: destination, append: { before: page, revisionId: result.revisionId } };
}

function moveUndo(host: TransferHost, view: EditorView, origin: Origin, original: EditorState,
  moved: PMNode, sourceRevision: string, append: Append, serialize: (doc: PMNode) => string) {
  const { before, revisionId } = append;
  const sourceUrl = `/api/documents/${origin.documentId}/peek`;
  const destinationUrl = `/api/documents/${before.documentId}`;
  const current = () => !view.isDestroyed && view.editable && view.state.doc === moved && host.sourceCurrent(sourceRevision);
  return {
    failureMessage: "Couldn’t finish undoing the move. Check both pages before removing any copies.",
    async run() {
      if (!current()) throw new Error();
      const [source, destination] = await Promise.all([
        governanceRequest<Page>(sourceUrl), governanceRequest<Page>(destinationUrl + "/peek"),
      ]);
      if (!current() || !source.editHref || source.documentId !== origin.documentId || source.workspaceId !== origin.workspaceId ||
          source.revisionId !== sourceRevision || !destination.editHref || destination.documentId !== before.documentId ||
          destination.workspaceId !== before.workspaceId || destination.sourceId !== before.sourceId || destination.revisionId !== revisionId) {
        throw new Error();
      }

      // Restore the pre-move history too. Ordinary local undo would leave
      // a Redo that deletes the only copy once the append is reverted.
      view.updateState(original);
      const restored = original.doc;
      if (view.state.doc !== restored) throw new Error();
      const restoredRevision = await host.saveSource(serialize(restored));
      if (!restoredRevision || restoredRevision === sourceRevision || view.isDestroyed ||
          view.state.doc !== restored || !host.sourceCurrent(restoredRevision)) throw new Error();

      // If another writer got there during the source save, leave both copies.
      const result = await governanceRequest<{ revisionId: string }>(destinationUrl, "PATCH", {
        expectedCurrentRevisionId: revisionId, title: before.title, markdown: before.markdown,
      });
      if (!result?.revisionId) throw new Error();
    },
  };
}

/** Write first. Only after a confirmed destination commit remove the exact
 * source snapshot, in one undoable editor transaction. If editing resumed,
 * leave both copies. Source autosave keeps its own revision conflict guard. */
export async function transferBlocks(ctx: Ctx, view: EditorView, blocks: EditorBlock[], origin: Origin,
  action: Action, destination: Destination | string, host?: TransferHost) {
  const { doc } = view.state;
  const content = clipboardSlice(doc, blocks).content;
  const markdown = ctx.get(serializerCtx)(withoutAnchors(doc.copy(content)));
  if (!markdown.trim()) throw new Error("Empty block");
  const { page, append } = await writeDestination(origin, destination, markdown);
  const href = documentPath(origin.workspaceId, page.sourceId, page.documentId);
  const link = { href, label: "Open destination" };
  if (action === "Copy") {
    host?.notify({ message: `Copied to “${page.title}”.`, link });
    return true;
  }
  if (view.isDestroyed || !view.editable || view.state.doc !== doc) return false;
  const { state } = view;
  const tr = action === "Move" ? deleteBlocks(state, blocks) : pasteOverBlocks(state, blocks,
    Fragment.from(state.schema.nodes.paragraph.create(null, state.schema.text(page.title, [state.schema.marks.link.create({ href })]))));
  if (!tr) return false;
  setBlockRange(view, tr, null);
  if (host && action === "Move" && append) {
    const moved = view.state.doc;
    const serialize = ctx.get(serializerCtx);
    try {
      const revision = await host.saveSource(serialize(moved));
      const current = revision && !view.isDestroyed && view.state.doc === moved && host.sourceCurrent(revision);
      host.notify({
        message: `Moved to “${page.title}”.`, link,
        undo: current ? moveUndo(host, view, origin, state, moved, revision, append, serialize) : undefined,
      });
    } catch {
      host.notify({ message: "Saved to the destination. Check the original page’s save status.", link, tone: "danger" });
    }
  } else if (action === "Turn into page") {
    host?.notify({ message: `Created “${page.title}”.`, link });
  }
  return true;
}

export function openTransfer(ctx: Ctx, view: EditorView, blocks: EditorBlock[], origin: Origin, action: Action, host?: TransferHost) {
  const { doc } = view.state;
  const dialog = document.createElement("dialog");
  dialog.className = "m-auto w-[min(28rem,94vw)] rounded-xl border border-kh-border bg-kh-bg p-5 text-kh-text shadow-popover backdrop:bg-black/30";
  const heading = document.createElement("h2");
  heading.className = "text-body font-semibold";
  const create = action === "Turn into page";
  heading.textContent = create ? action : `${action} ${blocks.length} ${blocks.length === 1 ? "block" : "blocks"} to…`;
  dialog.setAttribute("aria-label", heading.textContent);
  const input = document.createElement("input");
  input.className = fieldClasses({ className: "my-3 w-full" });
  input.placeholder = create ? "New page title" : "Find a page";
  input.setAttribute("aria-label", input.placeholder);
  input.maxLength = 512;
  const list = document.createElement("div");
  list.className = "grid max-h-[40vh] overflow-y-auto";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.className = "my-2 text-body-sm text-kh-text-muted";
  const actions = document.createElement("div");
  actions.className = "mt-4 flex justify-end gap-2";
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  cancel.className = buttonClasses({ variant: "secondary" });
  cancel.onclick = () => dialog.close();
  const submit = document.createElement("button");
  submit.className = buttonClasses();
  submit.textContent = create ? "Create page" : action;
  submit.disabled = true;
  actions.append(cancel, submit);
  dialog.append(heading, input, list, status, actions);
  document.body.append(dialog);
  let busy = false;
  let destination: Destination | string | undefined;
  const current = () => !view.isDestroyed && view.editable && view.state.doc === doc;
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  dialog.onclose = () => { dialog.remove(); if (!view.isDestroyed) view.focus(); };
  dialog.onkeydown = event => event.stopPropagation();
  dialog.showModal();
  input.focus();
  if (create) {
    input.value = blocks[0].node.textContent.trim().slice(0, 80);
    input.select();
    const update = () => { destination = input.value.trim(); submit.disabled = !destination; };
    input.oninput = update;
    status.textContent = "Replace the selected blocks with a link to a new page in this workspace.";
    update();
  } else {
    status.textContent = "Loading pages…";
    void governanceRequest<LinkTargetsView>(`/api/workspaces/${origin.workspaceId}/link-targets`).then(data => {
      const pages = data.targets.filter(page => page.documentId !== origin.documentId);
      const update = () => {
        const query = input.value.trim().toLowerCase();
        const matches = pages.filter(page => page.title.toLowerCase().includes(query));
        submit.disabled = true;
        destination = undefined;
        status.textContent = !matches.length ? "No matching pages." : data.truncated ? "Showing recently edited pages." : "Add to the end of a page. Its readers will see these blocks.";
        list.replaceChildren(...matches.slice(0, 50).map(page => {
          const button = document.createElement("button");
          button.className = buttonClasses({ variant: "ghost", className: "min-w-0 gap-2 aria-pressed:bg-kh-bg-selected" });
          const title = document.createElement("span");
          title.className = "flex-1 truncate text-left text-kh-text";
          title.textContent = page.title;
          const source = document.createElement("span");
          source.className = "max-w-[45%] truncate text-caption";
          source.textContent = page.sourceName;
          button.append(title, source);
          button.onclick = () => {
            list.querySelector("[aria-pressed=true]")?.setAttribute("aria-pressed", "false");
            button.setAttribute("aria-pressed", "true");
            destination = page;
            submit.disabled = false;
          };
          return button;
        }));
      };
      input.oninput = update;
      update();
    }).catch(error => { status.textContent = governanceFailure(error).message; });
  }
  submit.onclick = async () => {
    if (!destination || busy) return;
    if (!current()) { status.textContent = "The selection changed. Close this dialog and select the blocks again."; return; }
    busy = submit.disabled = input.disabled = cancel.disabled = list.inert = true;
    status.textContent = "Saving…";
    try {
      const done = await transferBlocks(ctx, view, blocks, origin, action, destination, host);
      if (done) dialog.close();
      else {
        status.textContent = "Saved to the destination. The original changed, so its blocks were kept.";
        cancel.textContent = "Close";
      }
    } catch (error) {
      status.textContent = (error instanceof Error && error.message ? error.message : governanceFailure(error).message) +
        " The original is unchanged. Check the destination before retrying.";
      submit.disabled = input.disabled = list.inert = false;
    } finally {
      busy = cancel.disabled = false;
    }
  };
  return () => dialog.close();
}
