import { diagramCache, type CachedDiagram, type DiagramCache } from "./diagram-cache";
import { heavyLayout, inLayoutContainer, waitForQuiet } from "./diagram-layout";

/**
 * What one diagram, and one document, may cost the tab that opened it (reader-mermaid spec, "When
 * a block is not drawn"). A drawing cannot be interrupted — Mermaid needs the DOM, so it cannot
 * run in a worker — and a shared page has no sign-in in front of it.
 */
export const MAX_DIAGRAM_CHARS = 10_000;
export const MAX_DIAGRAMS = 50;
/** How long the browser has to show it can load a drawing as an image; past it the drawing is refused. */
export const DECODE_TIMEOUT_MS = 10_000;

/**
 * An image cannot use a font the page loaded. Measuring in the product's and drawing in the
 * system's would clip the labels, so a diagram is measured and drawn in the system's.
 */
export const DIAGRAM_FONT = "ui-sans-serif, system-ui, sans-serif";

export const DIAGRAM_REASONS = {
  unparsed: "Could not draw this diagram:",
  long: "This diagram is too long to draw.",
  many: "Too many diagrams on this page; this one is left as code.",
  unsupported: "This kind of diagram cannot be drawn here yet.",
  unloaded: "Diagrams could not be loaded.",
};

/**
 * The diagram types that are drawn, by the id Mermaid's detector gives each. Any other type is left as code
 * before Mermaid lays anything out, because laying out is when a type could write the author's text into
 * this page as HTML (reader-mermaid spec, "What B does not cover"). A type is here only because
 * scripts/test/mermaid-assumptions.mjs, which holds a copy of this list, has laid it out in a browser with
 * hostile text and seen no element of the author's choosing: add one there first, and here when it passes.
 */
export const DRAWN_TYPES = ["flowchart-v2", "sequence", "classDiagram", "stateDiagram", "er", "gantt", "pie", "mindmap", "timeline", "quadrantChart", "gitGraph", "requirement", "c4", "sankey", "xychart", "block", "kanban", "packet", "radar", "treemap"];

export type Drawing = { url: string; type: string; width: number; height: number };
export type DiagramOutcome = { drawn: Drawing } | { reason: string };
export type DiagramEngine = {
  /**
   * What `render` would draw of this text, found by parsing it and laying nothing out. No `type` when
   * Mermaid can tell none; `error` is what its parser said of a text it could not read.
   */
  inspect(source: string): Promise<{ type?: string; error?: unknown }>;
  beforeLayout?(wanted: () => boolean): Promise<void>;
  render(id: string, source: string, layout?: "dagre"): Promise<{ svg: string; diagramType: string }>;
};
/** What the queue needs of a browser, handed to it so that its rules can be read without one. */
export type DiagramDeps = {
  theme?(): string;
  cache?: DiagramCache;
  load(): Promise<DiagramEngine>;
  toUrl(svg: string): string;
  /** Whether the browser can show what is at `url` as an image. */
  decodes(url: string): Promise<boolean>;
  revoke(url: string): void;
  pause(): Promise<void>;
};

const MAX_REASON_CHARS = 200;

function said(error: unknown): string {
  return String(error instanceof Error ? error.message : error).split("\n")[0].slice(0, MAX_REASON_CHARS);
}

/** The size the drawing asks for, from its root's `viewBox`; `null` when it gives none. */
function sizeOf(svg: string): { width: number; height: number } | null {
  const box = /<svg[^>]*\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(svg);
  if (!box) return null;
  const width = Math.ceil(Number(box[1])), height = Math.ceil(Number(box[2]));
  return width > 0 && height > 0 ? { width, height } : null;
}

const XLINK = 'xmlns:xlink="http://www.w3.org/1999/xlink"';

/**
 * The two things Mermaid 12.2.0 writes that an image cannot read, mended; nothing else is rewritten. An image
 * is parsed as XML, and Mermaid's string is HTML's serialisation: a non-breaking space comes out as `&nbsp;`,
 * an entity XML does not know, and a link (`click A href "…"`) as `xlink:href` with the prefix undeclared,
 * since Mermaid declares it only when it is given a container. Either made the whole picture fail to load.
 */
function mended(svg: string): string {
  const spaced = svg.replaceAll("&nbsp;", "&#160;");
  const root = /<svg\b[^>]*>/.exec(spaced)?.[0] ?? "";
  return spaced.includes("xlink:") && !root.includes("xmlns:xlink=") ? spaced.replace(/<svg\b/, `<svg ${XLINK}`) : spaced;
}

/**
 * Draws the page's diagrams one at a time, in the order they ask, and keeps the URL each one is
 * shown from. The SVG Mermaid returns goes into `toUrl` and nowhere else: it is never parsed by
 * the page. Everything it declines is an outcome with a reason, never a throw. Only the newest
 * request for a block is drawn: an older one that has not begun is dropped, and one under way
 * keeps no URL, so the picture a block shows lasts until its replacement exists. A URL is kept only
 * once the browser has shown it can load it as an image: a picture that would not load is refused.
 */
export function createDiagramQueue(deps: DiagramDeps) {
  let engine: Promise<DiagramEngine> | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  let serial = 0;
  const urls = new Map<object, string>();
  const gone = new WeakSet<object>();
  const newest = new WeakMap<object, number>();

  function discard(url: string) {
    try {
      deps.revoke(url);
    } catch {
      // revoke failure does not stop the queue
    }
  }

  function release(key: object) {
    const url = urls.get(key);
    if (url === undefined) return;
    urls.delete(key);
    discard(url);
  }

  // Only cache successful, validated drawings. Each consumer still owns its
  // own decoded Blob URL. A superseded reader can finish work for the editor.
  const drawings = new Map<string, CachedDiagram>();
  const persisted = new WeakSet<CachedDiagram>();
  function remember(key: string, drawing: CachedDiagram) {
    drawings.set(key, drawing);
    if (drawings.size > 16) drawings.delete(drawings.keys().next().value!);
  }

  // Treat storage as untrusted. Derive dimensions from the SVG again and
  // only ever hand its contents to the image decoder, never to the DOM.
  function valid(hit: CachedDiagram | undefined): hit is CachedDiagram {
    if (!hit || typeof hit !== "object" || "reason" in hit || typeof hit.svg !== "string" || hit.svg.length > 250_000 || !DRAWN_TYPES.includes(hit.type)) return false;
    const size = sizeOf(hit.svg);
    return !!size && size.width === hit.width && size.height === hit.height && !/<foreignObject[\s>]/i.test(hit.svg);
  }

  /**
   * `wanted` is asked after each step that waits, before the next: a request that has been superseded or
   * forgotten returns at once with a reason nobody reads (`one` checks it again), so Mermaid is not asked to lay
   * out what nobody is waiting for.
   */
  async function render(source: string, wanted: () => boolean): Promise<{ svg: string; type: string; width: number; height: number } | { reason: string }> {
    let loaded: DiagramEngine;
    try {
      loaded = await (engine ??= deps.load());
    } catch {
      // Not kept: the next block asks again, in case it was the network.
      engine = undefined;
      return { reason: DIAGRAM_REASONS.unloaded };
    }
    if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
    // Decided here, before anything is laid out: afterwards is too late, the page has already held the layout.
    let seen: { type?: string; error?: unknown };
    try {
      seen = await loaded.inspect(source);
    } catch {
      return { reason: DIAGRAM_REASONS.unsupported };
    }
    if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
    if (!seen.type || !DRAWN_TYPES.includes(seen.type)) return { reason: DIAGRAM_REASONS.unsupported };
    if ("error" in seen) return { reason: `${DIAGRAM_REASONS.unparsed} ${said(seen.error)}` };
    let result: { svg: string; diagramType: string };
    try {
      const heavy = heavyLayout(source);
      if (loaded.beforeLayout && heavy) {
        await loaded.beforeLayout(wanted);
        if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
      }
      // Dagre avoids the ELK download for small flowcharts, but its single
      // synchronous layout stalls input longer on large diagrams.
      const layout = !heavy && seen.type === "flowchart-v2" ? "dagre" : undefined;
      result = await loaded.render(`kh-diagram-${++serial}`, source, layout);
    } catch (error) {
      return { reason: `${DIAGRAM_REASONS.unparsed} ${said(error)}` };
    }
    const size = sizeOf(result.svg);
    // HTML inside an SVG draws unevenly as an image; a picture with its labels missing is worse than code.
    if (!size || !DRAWN_TYPES.includes(result.diagramType) || /<foreignObject[\s>]/i.test(result.svg)) return { reason: DIAGRAM_REASONS.unsupported };
    return { svg: result.svg, type: result.diagramType, ...size };
  }

  /** Whether the browser showed, within `DECODE_TIMEOUT_MS`, that it can load `url` as an image. A check that never settles must not stop the queue. */
  async function decoded(url: string): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), DECODE_TIMEOUT_MS); });
    try {
      return await Promise.race([deps.decodes(url), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function one(key: object, request: number, source: string, retry = false): Promise<DiagramOutcome> {
    // Nobody is waiting for the drawing of a block that went or has been asked for again: its
    // URL, if it has one, is for whoever asked last (or `forget` has given it back).
    const wanted = () => newest.get(key) === request && !gone.has(key);
    if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
    const scope = deps.cache?.scope(key);
    const theme = deps.theme?.();
    const id = JSON.stringify([scope, theme, source]);
    const memory = deps.theme ? drawings.get(id) : undefined;
    const stored = !memory && scope && !retry ? await deps.cache?.read(id) : undefined;
    if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
    const cached = memory ?? (valid(stored) ? stored : undefined);
    const result = cached ?? await render(source, wanted);
    const reusable = "svg" in result && result.svg.length <= 250_000 && deps.theme && theme === deps.theme();
    if (reusable && !cached) remember(id, result);
    if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
    if ("reason" in result) {
      release(key);
      return result;
    }
    let url: string | undefined;
    let loads = false;
    try {
      url = deps.toUrl(mended(result.svg));
      // An `<img>` says nothing when its source is not an image: the reader would see a broken picture over a
      // closed source. Asked here, while the block still reads as code.
      loads = await decoded(url);
    } catch {
      // a URL that cannot be made, or checked, is a drawing that cannot be shown
    }
    if (url !== undefined && !(loads && wanted())) discard(url);
    if (!wanted()) return { reason: DIAGRAM_REASONS.unsupported };
    release(key);
    if (url === undefined || !loads) {
      drawings.delete(id);
      if (cached && !retry) return one(key, request, source, true);
      return { reason: DIAGRAM_REASONS.unsupported };
    }
    if (reusable) {
      if (cached) remember(id, result);
      if (scope && !persisted.has(result)) {
        persisted.add(result);
        if (result !== stored) void deps.cache?.write(id, result);
      }
    }
    urls.set(key, url);
    return { drawn: { url, type: result.type, width: result.width, height: result.height } };
  }

  return {
    draw(key: object, index: number, source: string): Promise<DiagramOutcome> {
      gone.delete(key);
      const request = (newest.get(key) ?? 0) + 1;
      newest.set(key, request);
      const declined = index >= MAX_DIAGRAMS ? DIAGRAM_REASONS.many : source.length > MAX_DIAGRAM_CHARS ? DIAGRAM_REASONS.long : null;
      if (declined) {
        // The block reads as code from here on: the picture it showed, if it had one, is given back.
        release(key);
        return Promise.resolve({ reason: declined });
      }
      const job = tail.then(() => one(key, request, source));
      // `one` does not reject; pause failures are caught so they do not break the queue.
      tail = job.then(() => deps.pause()).catch(() => {});
      return job;
    },
    forget(key: object) {
      gone.add(key);
      release(key);
    },
  };
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * Mermaid's `base` theme, given the product's tokens as they resolve now (design language §8,
 * "Diagrams in a document"). Read at each drawing, so no colour is declared here and a change of
 * theme is a redraw. The background is the page's: the image is transparent.
 */
function themeVariables() {
  const text = token("--kh-text"), line = token("--kh-text-muted"), fill = token("--kh-bg-subtle"), border = token("--kh-border-strong"), note = token("--kh-highlight");
  return {
    fontFamily: DIAGRAM_FONT, background: "transparent",
    primaryColor: fill, secondaryColor: fill, tertiaryColor: fill, mainBkg: fill,
    primaryBorderColor: border, secondaryBorderColor: border, tertiaryBorderColor: border, clusterBorder: border,
    primaryTextColor: text, secondaryTextColor: text, tertiaryTextColor: text, textColor: text, titleColor: text,
    lineColor: line,
    noteBkgColor: note, noteTextColor: text, noteBorderColor: border,
  };
}

/**
 * The keys a diagram's own text (a `%%{init}%%` directive, YAML frontmatter `config:`) may not set, at any depth.
 * The first six are Mermaid's defaults. `htmlLabels` is here because a directive could otherwise turn HTML labels
 * back on, and `dompurifyConfig` so that the sanitiser below stays ours. The next six keep a diagram from choosing
 * its own style, font, theme or layout engine: `themeCSS` and the two fonts are written into the `<style>` Mermaid
 * puts in this page while it lays a drawing out, where a `url()` is fetched, and the theme is the reader's.
 * `linkColor`, a sankey's, is the last: it is used as a paint, where a `url()` is fetched too.
 * Our own `initialize` is not subject to the list, so the theme below still follows the page.
 * scripts/test/mermaid-assumptions.mjs checks each in a browser with a copy of this list, and
 * tests/unit/mermaid-assumptions-lists.test.ts fails when the two differ.
 */
const SECURE = ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges", "htmlLabels", "dompurifyConfig", "themeCSS", "fontFamily", "altFontFamily", "theme", "themeVariables", "layout", "linkColor"];

/**
 * What Mermaid's sanitiser leaves of the tags in a label: a line break, and no attribute (`data-` and `aria-`
 * ones are allowed whatever `ALLOWED_ATTR` says, unless the two flags below say not). Its default lets
 * `<img>`, `<video>` and `<a>` through, and text holding `$$…$$` is written into the page as an HTML label
 * whatever `htmlLabels` says, so a sequence or class diagram could otherwise put such an element in this page
 * while it is laid out. With this, what is written there is text.
 */
const SANITIZER = { ALLOWED_TAGS: ["br"], ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false };

const browser: DiagramDeps = {
  cache: diagramCache,
  theme: () => readTheme(),
  // `import()`, so a page with no diagram never fetches Mermaid; tests/unit/composer-bundle.test.ts holds that.
  async load() {
    const { default: mermaid } = await import("mermaid");
    // Before each drawing, not once: the theme's colours are read as they are now.
    // `strict`, no HTML labels, `secure` and the sanitiser are what guard the moment Mermaid lays a drawing out in this page.
    const configure = (layout?: "dagre") => mermaid.initialize({
      ...(layout ? { layout } : {}),
      startOnLoad: false, securityLevel: "strict", htmlLabels: false, suppressErrorRendering: true,
      secure: SECURE, dompurifyConfig: SANITIZER,
      theme: "base", themeVariables: themeVariables(), fontFamily: DIAGRAM_FONT,
    });
    return {
      // `parse` goes the way `render` goes as far as the type (the same frontmatter, directives, comments and
      // detectors, read in 12.2.0's `processAndSetConfigs` and `Diagram.fromText`) and stops before any layout.
      async inspect(source) {
        configure();
        try {
          return { type: (await mermaid.parse(source)).diagramType };
        } catch (error) {
          // Nothing is drawn of a text that does not parse; the type only chooses which reason is given.
          try { return { type: mermaid.detectType(source), error }; } catch { return { error }; }
        }
      },
      beforeLayout: waitForQuiet,
      async render(id, source, layout) {
        configure(layout);
        // `bindFunctions` is not taken: nothing in a diagram may be clicked.
        const { svg, diagramType } = await inLayoutContainer(container => mermaid.render(id, source, container));
        return { svg, diagramType };
      },
    };
  },
  toUrl: (svg) => URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
  decodes: (url) => new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0);
    image.onerror = () => resolve(false);
    image.src = url;
  }),
  revoke: (url) => URL.revokeObjectURL(url),
  pause: () => new Promise((resolve) => setTimeout(resolve)),
};

/** Waiting for visibility must never block other diagrams in the serial queue. */
export function nearViewport(queue: ReturnType<typeof createDiagramQueue>) {
  const waiting = new WeakMap<object, () => void>();
  function forget(key: object) {
    waiting.get(key)?.();
    queue.forget(key);
  }
  return {
    forget,
    draw(key: object, index: number, source: string): Promise<DiagramOutcome> {
      waiting.get(key)?.();
      if (typeof IntersectionObserver === "undefined" || !(key instanceof Element) ||
        index >= MAX_DIAGRAMS || source.length > MAX_DIAGRAM_CHARS) return queue.draw(key, index, source);
      return new Promise(resolve => {
        const observer = new IntersectionObserver(entries => {
          if (waiting.get(key) !== cancel || !entries.some(entry => entry.isIntersecting)) return;
          observer.disconnect();
          waiting.delete(key);
          resolve(queue.draw(key, index, source));
        }, { root: key.closest(".kh-document-pane"), rootMargin: "600px" });
        const cancel = () => {
          observer.disconnect();
          waiting.delete(key);
          resolve({ reason: DIAGRAM_REASONS.unsupported });
        };
        waiting.set(key, cancel);
        observer.observe(key);
      });
    },
  };
}

let shared: ReturnType<typeof nearViewport> | undefined;
export const diagrams = () => (shared ??= nearViewport(createDiagramQueue(browser)));

const themeListeners = new Set<() => void>();
let themeObserver: MutationObserver | undefined;

/** Tells `listener` when the reader changes theme. One observer for the page, whoever asks. */
export function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  if (!themeObserver) {
    themeObserver = new MutationObserver(() => themeListeners.forEach((each) => each()));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }
  return () => { themeListeners.delete(listener); };
}

export const readTheme = () => document.documentElement.dataset.theme ?? "";
