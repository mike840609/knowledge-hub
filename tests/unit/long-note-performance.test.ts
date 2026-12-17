// @vitest-environment jsdom
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { expect, test } from "vitest";
import { createEditorReviewPathsPlugin, updateEditorReviewPaths } from "@/components/knowledge/editor/review-paths";
import { updateDocumentHeadingAliases } from "@/server/document-heading-aliases";

// Timings depend on machine load. Opt in on an idle machine and compare the same fixtures.
const bench = test.skipIf(process.env.EDITOR_BENCHMARK !== "1");
function report(operation: string, samples: number[]) {
  samples.sort((a, b) => a - b);
  console.log(JSON.stringify({ operation, samples: samples.length, medianMs: samples[Math.floor(samples.length / 2)], maxMs: samples.at(-1) }));
}

bench("sequential heading alias updates across 200 headings and 800 paragraphs", () => {
  const lines = Array.from({ length: 1000 }, (_, i) => i % 5 ? "Notes for item " + i : "## Section " + i);
  let before = lines.join("\n\n");
  const samples: number[] = [];
  for (let i = 0; i < 12; i++) {
    lines[92] += "x";
    const next = lines.join("\n\n");
    const start = performance.now();
    const aliases = updateDocumentHeadingAliases("benchmark", before, next, []);
    if (i) samples.push(performance.now() - start);
    expect(aliases).toEqual([]);
    before = next;
  }
  report("aliases", samples);
}, 60000);

bench("review paths after editing one paragraph in a 1000 paragraph document", () => {
  const schema = new Schema({ nodes: {
    doc: { content: "paragraph+" }, paragraph: { content: "text*", toDOM: () => ["p", 0] }, text: {},
  } });
  const lines = Array.from({ length: 1000 }, (_, i) => "Notes for item " + i);
  const doc = schema.node("doc", null, lines.map(line => schema.node("paragraph", null, schema.text(line))));
  const view = new EditorView(document.body, { state: EditorState.create({ doc, plugins: [createEditorReviewPathsPlugin()] }) });
  const samples: number[] = [];
  try {
    for (let i = 0; i < 12; i++) {
      lines[0] = "x" + lines[0];
      const markdown = lines.join("\n\n");
      const start = performance.now();
      view.dispatch(view.state.tr.insertText("x", 1));
      const proven = updateEditorReviewPaths(view, markdown);
      if (i) samples.push(performance.now() - start);
      expect(proven).toBe(true);
      expect(view.dom.querySelectorAll("[data-review-path]")).toHaveLength(1000);
    }
    report("review", samples);
  } finally {
    view.destroy();
  }
}, 60000);

bench("single-paragraph autosaves in 1000 formatted blocks", async () => {
  const { createMarkdownEditor } = await import("@/components/knowledge/editor/editor-core");
  const { editorViewCtx, serializerCtx } = await import("@milkdown/kit/core");
  const markdown = Array.from({ length: 1000 }, (_, i) => i % 12 === 0
    ? "## Release section " + i
    : "The **version " + i + "** proposal is ready for review. See `docs/v" + i + ".md` and [documentation](https://example.org)."
  ).join("\n\n");
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({
    root, markdown, initialDocumentKey: "benchmark", className: "kh-editor", ariaLabel: "Content",
    editable: true, onUserEdit() {}, allowImage: () => false,
  });
  try {
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    const serialize = editor.action(ctx => ctx.get(serializerCtx));
    const full: number[] = [], incremental: number[] = [];
    for (let i = 0; i < 9; i++) {
      view.dispatch(view.state.tr.insertText("x", view.state.doc.child(0).nodeSize + 1));
      const start = performance.now();
      const current = editor.getMarkdown();
      const split = performance.now();
      const expected = serialize(view.state.doc);
      if (i) {
        full.push(performance.now() - split);
        incremental.push(split - start);
      }
      expect(current).toBe(expected);
    }
    report("serialize-full", full);
    report("serialize-incremental", incremental);
  } finally {
    await editor.destroy();
    root.remove();
  }
}, 60000);
