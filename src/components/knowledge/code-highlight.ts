import { heavyLayout } from "./diagram-layout";
import type { Element, ElementContent, Root, RootContent } from "hast";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import groovy from "highlight.js/lib/languages/groovy";
import protobuf from "highlight.js/lib/languages/protobuf";
import { common, createLowlight } from "lowlight";
import type { PluggableList } from "unified";

/**
 * The languages a fenced block can be coloured as: lowlight's `common` set and three more the
 * platform's own files are written in. Each is imported on its own from highlight.js rather than
 * taking lowlight's `all` — that is 192 grammars in the bundle for the sake of three.
 *
 * Anything else is left as plain text, not guessed at. Daily-driver spec §5, which lists what
 * `common` holds.
 */
export const HIGHLIGHT_LANGUAGES = { ...common, dockerfile, groovy, protobuf };

/**
 * What one block, and one document, may cost. Colouring is linear in the text at best and a
 * grammar's worst case is not, so a pasted log or a minified bundle must not decide how long a
 * page takes — and neither may a document that is nothing but code: measured, colouring costs
 * about 5 ms per KB, so a 1 MB document of fenced code would take seconds longer to render than
 * the same document uncoloured, on every load, and a shared page has no sign-in in front of it.
 *
 * Counted in characters, since characters and not bytes are what the highlighter walks; a block's
 * count is its code and the newline Markdown puts at its end. A block goes over either limit and it
 * is left plain; the blocks after it are judged on their own.
 */
export const MAX_HIGHLIGHT_CHARS = 20_000;
export const MAX_HIGHLIGHT_DOCUMENT_CHARS = 100_000;

/**
 * How deeply the coloured output may nest. Real code comes out a handful of levels deep; `/*`
 * repeated in Rust or Swift, whose block comments nest, comes out as many levels as it has `/*`,
 * and rendering that overflows the stack (seen at 3,000 levels, inside 20,000 characters, and
 * not at 5,000 — it depends on how warm the engine is, which is why the limit is far below any
 * of it). A stack overflow while rendering takes the whole page with it.
 */
export const MAX_HIGHLIGHT_DEPTH = 50;

export type CodeHighlightOptions = {
  languages?: NonNullable<Parameters<typeof createLowlight>[0]>;
  maxBlockChars?: number;
  maxDocumentChars?: number;
  maxDepth?: number;
};

/** The block's text. Walks with a list of its own, not by recursion: it is given trees of any depth. */
function textOf(node: Element): string {
  let text = "";
  const pending: ElementContent[] = [...node.children].reverse();
  while (pending.length > 0) {
    const next = pending.pop()!;
    if (next.type === "text") text += next.value;
    else if (next.type === "element") for (let i = next.children.length - 1; i >= 0; i--) pending.push(next.children[i]);
  }
  return text;
}

/** The deepest element in `children`, counting them as level 1. Not recursive, for the same reason. */
function depthOf(children: readonly RootContent[]): number {
  let deepest = 0;
  const pending: [RootContent, number][] = children.map((child) => [child, 1]);
  while (pending.length > 0) {
    const [next, depth] = pending.pop()!;
    if (next.type !== "element") continue;
    deepest = Math.max(deepest, depth);
    for (const child of next.children) pending.push([child, depth + 1]);
  }
  return deepest;
}

/**
 * The language a fence names, from the `language-x` class Markdown gives its `<code>`; `false` for
 * a block marked `no-highlight`, and `undefined` for one that names nothing.
 */
function languageOf(node: Element): string | false | undefined {
  const classes = Array.isArray(node.properties.className) ? node.properties.className.map(String) : [];
  if (classes.includes("no-highlight") || classes.includes("nohighlight")) return false;
  for (const name of classes) {
    if (name.startsWith("language-")) return name.slice("language-".length);
    if (name.startsWith("lang-")) return name.slice("lang-".length);
  }
  return undefined;
}

// Follow document order without finding the index of every element among
// its siblings. Never descend into a fence's potentially deep coloured output.
function visitCodeBlocks(parent: Root | Element, apply: (code: Element) => void) {
  for (const child of parent.children) {
    if (child.type !== "element") continue;
    if (child.tagName === "code" && parent.type === "element" && parent.tagName === "pre") apply(child);
    else visitCodeBlocks(child, apply);
  }
}

// The grammars are the same for each page. Only the amount spent on
// highlighting belongs to the document. Custom language sets stay isolated.
let highlighter: ReturnType<typeof createLowlight> | undefined;
function defaultHighlighter() {
  return highlighter ??= createLowlight(HIGHLIGHT_LANGUAGES);
}

/**
 * Colours the fenced blocks that name a language it has, within the limits above. Everything it
 * declines — no language, a language it does not have, too big, too much already, nested too deep,
 * a grammar that throws — it leaves exactly as it found it, as plain text, and none of them is an
 * error: the page still renders. It never guesses a language.
 *
 * This is `rehype-highlight`'s job, written out, because that package cannot be given these limits:
 * it recurses into what it has just produced, so the depth that overflows the stack overflows it
 * first. The output is hast, never HTML text.
 */
export function rehypeCodeHighlight(options: CodeHighlightOptions = {}) {
  const { languages = HIGHLIGHT_LANGUAGES, maxBlockChars = MAX_HIGHLIGHT_CHARS, maxDocumentChars = MAX_HIGHLIGHT_DOCUMENT_CHARS, maxDepth = MAX_HIGHLIGHT_DEPTH } = options;
  let lowlight: ReturnType<typeof createLowlight> | undefined;

  return (tree: Root) => {
    let spent = 0;
    visitCodeBlocks(tree, node => {
      const language = languageOf(node);
      if (!language) return;
      lowlight ??= languages === HIGHLIGHT_LANGUAGES ? defaultHighlighter() : createLowlight(languages);
      if (!lowlight.registered(language)) return;

      const text = textOf(node);
      if (text.length > maxBlockChars || spent + text.length > maxDocumentChars) return;
      // Spent when it is tried, not when it succeeds: a block that is then refused for its depth has cost what it cost.
      spent += text.length;

      let coloured: Root;
      try {
        coloured = lowlight.highlight(language, text);
      } catch {
        return;
      }
      if (depthOf(coloured.children) > maxDepth) return;

      const classes = Array.isArray(node.properties.className) ? node.properties.className : [];
      node.properties.className = ["hljs", ...classes];
      // Only elements and text: a doctype cannot come out of a highlighter, which the type does not know.
      node.children = coloured.children as ElementContent[];
    });
  };
}

/** A run of a block's text and the classes of the highlighter's spans around it, outermost first: offsets into the text. */
export type CodeRun = { from: number; to: number; classes: string[] };

/**
 * What the reader spends of its document budget on a block as the editor holds it, or `null` where `rehypeCodeHighlight`
 * passes the block by without spending: no language, one it does not have, over `MAX_HIGHLIGHT_CHARS`. The reader's
 * text is the editor's and the newline Markdown puts after it, so both count and limit that.
 */
export function codeCost(text: string, language: string): number | null {
  const chars = text ? text.length + 1 : 0;
  if (!language || chars > MAX_HIGHLIGHT_CHARS) return null;
  return defaultHighlighter().registered(language) ? chars : null;
}

/**
 * The editor's colouring of one block (live code block spec, decision 2): the same highlighter and limits as
 * `rehypeCodeHighlight`, as runs the editor draws as nested spans around its own text. `null` wherever the reader
 * leaves a block plain: no language, one it does not have, over `MAX_HIGHLIGHT_CHARS`, nested past
 * `MAX_HIGHLIGHT_DEPTH`, a grammar that throws. The document's budget is the caller's, which sees every block.
 */
export function codeRuns(text: string, language: string): CodeRun[] | null {
  if (codeCost(text, language) === null) return null;
  let tree: Root;
  try {
    tree = defaultHighlighter().highlight(language, text);
  } catch {
    return null;
  }
  if (depthOf(tree.children) > MAX_HIGHLIGHT_DEPTH) return null;
  const runs: CodeRun[] = [];
  let at = 0;
  // A list of its own, not recursion, as above; children pushed in reverse so the text is met in order.
  const pending: [RootContent, string[]][] = tree.children.map((child): [RootContent, string[]] => [child, []]).reverse();
  while (pending.length > 0) {
    const [next, classes] = pending.pop()!;
    if (next.type === "text") {
      if (classes.length > 0 && next.value) runs.push({ from: at, to: at + next.value.length, classes });
      at += next.value.length;
    } else if (next.type === "element") {
      const own = Array.isArray(next.properties.className) ? next.properties.className.map(String).join(" ") : "";
      const inner = own ? [...classes, own] : classes;
      for (let i = next.children.length - 1; i >= 0; i--) pending.push([next.children[i], inner]);
    }
  }
  return runs;
}

/**
 * The lines a code block holds, counted as the copy button copies it: the newline Markdown puts
 * after the code is not a line of its own, and an empty block has none.
 */
export function lineCount(text: string): number {
  const code = text.endsWith("\n") ? text.slice(0, -1) : text;
  return code === "" ? 0 : code.split("\n").length;
}

/**
 * Marks each fenced block's `<code>` with `data-lines`, so the reader can open a long one
 * collapsed from the server and nothing moves when the page hydrates (code-block-label-collapse
 * spec §2). Every block, coloured or not: the count is the text's, not the highlighter's.
 */
export function rehypeCodeLines() {
  return (tree: Root) => {
    visitCodeBlocks(tree, node => {
      const text = textOf(node);
      node.properties.dataLines = lineCount(text);
      // Mark large previews before the first paint, including the editor's
      // read-only rendering. Keep the source in its original code element.
      if (languageOf(node) === "mermaid" && heavyLayout(text.replace(/\n$/, ""))) node.properties.dataLargeDiagram = "true";
    });
  };
}

/** `rehypePlugins` for `react-markdown`. */
export const codeHighlightPlugins: PluggableList = [rehypeCodeLines, rehypeCodeHighlight];
