import type { Root } from "mdast";
import { remarkCtx, schemaCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { ParserState, type MarkdownNode } from "@milkdown/kit/transformer";

// Large trees are single-use: remark transforms can mutate them. Isolate a
// cancellable parse from other work such as a live editor's outline updates.
export function prepareMarkdown(text: string, signal?: AbortSignal): Promise<Root | undefined> {
  if (text.length < 12000 || signal?.aborted || typeof Worker === "undefined") return Promise.resolve(undefined);
  return new Promise(resolve => {
    let worker: Worker | undefined;
    const cancel = () => finish();
    const timer = setTimeout(cancel, 5000);
    function finish(tree?: Root) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      worker?.terminate();
      worker = undefined;
      resolve(tree);
    }
    try {
      worker = new Worker(new URL("./markdown-parse.worker.ts", import.meta.url), { type: "module" });
      signal?.addEventListener("abort", cancel, { once: true });
      worker.onerror = worker.onmessageerror = cancel;
      worker.onmessage = ({ data }: MessageEvent<Root | null>) => finish(data?.type === "root" ? data : undefined);
      worker.postMessage(text);
    } catch { cancel(); }
  });
}

// This is Milkdown ParserState.run with its initial remark.parse already
// complete. Preserve the original text for plugins using source offsets.
export function editorDocument(ctx: Ctx, tree: Root, text: string) {
  const parser = new ParserState(ctx.get(schemaCtx));
  parser.next(ctx.get(remarkCtx).runSync(tree, text) as MarkdownNode);
  return parser.toDoc();
}

// Give input a turn but keep the continuation ahead of unrelated queued
// tasks. Repeated zero-delay timers can otherwise exhaust Milkdown's startup
// timeout while the full server-rendered article is still being hydrated.
export function yieldToInput(): Promise<void> {
  const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return scheduler?.yield?.() ?? new Promise<void>(resolve => setTimeout(resolve, 0));
}

// Transform the whole tree once so definitions and editor plugins can see
// every block. Only split the root's children, keeping one parser stack and
// leaving nested lists, tables, marks and the synchronous paste path intact.
export async function openingDocument(ctx: Ctx, tree: Root, text: string, signal?: AbortSignal) {
  const parser = new ParserState(ctx.get(schemaCtx));
  const root = ctx.get(remarkCtx).runSync(tree, text) as MarkdownNode;
  const blocks = root.children;
  if (root.type !== "root" || !blocks || blocks.length < 128) {
    parser.next(root);
  } else {
    parser.next({ ...root, children: [] });
    let start = performance.now();
    for (let index = 0; index < blocks.length; index += 32) {
      if (index && performance.now() - start >= 12) {
        await yieldToInput();
        signal?.throwIfAborted();
        start = performance.now();
      }
      parser.next(blocks.slice(index, index + 32));
    }
  }
  return parser.toDoc();
}
