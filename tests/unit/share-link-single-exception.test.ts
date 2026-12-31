import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Share-link spec §6.1 and the note-images spec: readShared is the only
 * path that returns the document without a caller. The image and review
 * projections can return only their own content. Two layers can serve
 * content, so both are checked:
 *
 * - the knowledge application services, where content is read: every public
 *   method or exported function that touches revisions or Markdown must take
 *   a `CallerContext`-typed parameter, except readShared;
 * - the web layer (src/server, src/app, src/components), which reaches
 *   content only through those services: nothing there may read revision
 *   repositories directly, and only the /s/:token projection may call the
 *   caller-less entry.
 */

function filesUnder(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = path.join(root, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

/** The text between a `(` at `open` and its matching `)`. */
function parenthesised(source: string, open: number): string {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "(") depth += 1;
    if (source[index] === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return source.slice(open + 1);
}

/** The comma-separated arguments of a call, split only at depth zero. */
function topLevelArguments(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if ("([{".includes(text[index])) depth += 1;
    if (")]}".includes(text[index])) depth -= 1;
    if (text[index] === "," && depth === 0) {
      found.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  const last = text.slice(start).trim();
  return last ? [...found, last] : found;
}

type Callable = { file: string; name: string; parameters: string; body: string };

/** Public class methods (two-space indent) and exported functions, async or not. */
function callables(file: string): Callable[] {
  const source = readFileSync(file, "utf8");
  const found: Callable[] = [];
  const pattern = /^(?: {2}(?:public\s+)?(?:static\s+)?(?:async\s+)?|export\s+(?:async\s+)?function\s+)(\w+)\s*(?:<[^>(]*>)?\(/gm;
  for (const match of source.matchAll(pattern)) {
    const name = match[1];
    if (["constructor", "if", "for", "while", "switch", "catch", "return"].includes(name)) continue;
    const open = (match.index ?? 0) + match[0].length - 1;
    const parameters = parenthesised(source, open);
    const bodyStart = open + parameters.length + 2;
    // A declaration opens a body (`{`, after an optional return type); a call at the same indent ends in `;`.
    if (!/^\s*(?::[^;{]*)?\{/.test(source.slice(bodyStart))) continue;
    const nextMember = source.slice(bodyStart).search(/\n {2}(?:(?:public|private|static|async)\s+)*\w+\s*(?:<[^>(]*>)?\(|\nexport\s|\n}\n/);
    const body = source.slice(bodyStart, nextMember === -1 ? undefined : bodyStart + nextMember);
    found.push({ file: path.relative(process.cwd(), file), name, parameters, body });
  }
  return found;
}

const readsContent = (body: string) => /\bmarkdown\b|\.revisions\.|\brevision\.(title|markdown)\b/.test(body);

/**
 * A parameter that is a caller and cannot be absent. `caller: CallerContext | null`
 * and `caller?: CallerContext` name the type and promise nothing.
 */
const requiresCaller = (parameters: string) =>
  parameters.split(",").some((parameter) => /^\s*\w+\s*:\s*CallerContext\s*$/.test(parameter));
const namesCaller = (parameters: string) => /\bCallerContext\b/.test(parameters);

describe("the share link is the single caller-less content path", () => {
  it("every knowledge application entry that reads content takes a CallerContext, except readShared", () => {
    const offenders = filesUnder("src/modules/knowledge/application")
      .flatMap(callables)
      .filter((callable) => readsContent(callable.body) && !requiresCaller(callable.parameters))
      .map((callable) => `${path.basename(callable.file)}#${callable.name}`);
    expect(offenders).toEqual(["document-share-service.ts#readShared"]);
  });

  it("the web layer never reads revision repositories directly", () => {
    const offenders = ["src/server", "src/app", "src/components"]
      .flatMap(filesUnder)
      .filter((file) => /\.revisions\.\w+\(/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("the shared page never resolves links: nothing under /s/:token reaches the link services or their resolutions", () => {
    // A shared page is read by someone with no access to the Workspace. A
    // wikilink resolved there would be a link into content they cannot open,
    // and a resolution is a statement about what exists in the Workspace
    // (graph spec §12, D9). The renderer reads such links as their text when it
    // is given no resolutions, so the page must not be given any.
    const files = [...filesUnder(path.join("src", "app", "s")), path.join("src", "server", "share-read.ts")];
    const offenders = files
      .filter((file) => /link-graph-read|knowledge-link-service|rendered-links|applicationServices\(\)\.links|\.links\.(getDocumentLinks|getWorkspaceGraph|getLocalGraph)/.test(readFileSync(file, "utf8")))
      .map((file) => file);
    expect(offenders).toEqual([]);
    // A document link's page draws its reading column with no resolutions at all.
    const page = readFileSync(path.join("src", "app", "s", "[token]", "page.tsx"), "utf8");
    expect(page).toMatch(/<SharedReading\s+document=\{shared\}[^>]*\/>/);
    expect(page).not.toMatch(/\blinks=/);
    // The one exception (folder share spec §5): a folder page is given the links the caller-less
    // read already kept — those whose target is reachable through the same link — and nothing else.
    const passing = files.filter((file) => /\blinks=/.test(readFileSync(file, "utf8")));
    expect(passing).toEqual([path.join("src", "app", "s", "[token]", "shared-folder-page.tsx")]);
    const folderPage = readFileSync(passing[0], "utf8");
    expect(folderPage.match(/\blinks=\{[^}]*\}/g)).toEqual(["links={sharedFolderLinks(token, document.links, pagePath)}"]);
    // And the reading column reads whatever it is not given as text, never as a link that is missing.
    const reading = readFileSync(path.join("src", "components", "knowledge", "shared-reading.tsx"), "utf8");
    expect(reading).toMatch(/<MarkdownRenderer\s+markdown=\{document\.markdown\}\s+links=\{links\}\s+unresolvedAsText\b/);
  });

  it("only the /s/:token projection reaches the caller-less entry", () => {
    const callers = ["src/server", "src/app", "src/components"]
      .flatMap(filesUnder)
      .filter((file) => !file.endsWith(path.join("server", "composition.ts")))
      .filter((file) => /\breadShared(?:Target|Image)?\s*\(|\bshareReadService\s*\(/.test(readFileSync(file, "utf8")));
    expect(callers).toEqual([path.join("src", "server", "share-read.ts")]);
  });

  it("the share service has exactly the document, scoped image and content-free target paths", () => {
    // The content check above only sees methods whose bodies name Markdown or revisions. A new
    // caller-less method that judged a link without reading content would slip past it, so the
    // service's caller-less class methods are named outright (folder share spec, anti-goals; §3).
    const file = "src/modules/knowledge/application/document-share-service.ts";
    const source = readFileSync(file, "utf8");
    const methods = new Set([...source.matchAll(/^ {2}async (\w+)\s*\(/gm)].map((match) => match[1]));
    const callerless = callables(file)
      .filter((callable) => methods.has(callable.name) && !requiresCaller(callable.parameters))
      .map((callable) => callable.name);
    expect(callerless).toEqual(["readShared", "readSharedImage", "readSharedTarget"]);
    // A NAMED link is judged against the reader's id (named-recipient share spec). That id is an
    // option, not a caller: it names no CallerContext, so these entries stay caller-less above and
    // still answer with no one signed in, where a NAMED link refuses as a dead link does.
    for (const name of callerless) {
      const parameters = callables(file).find((callable) => callable.name === name)?.parameters ?? "";
      expect(parameters, name).toMatch(/\bviewerId\?: string \| null\b/);
      expect(namesCaller(parameters), name).toBe(false);
    }
    const image = callables(file).find((callable) => callable.name === "readSharedImage");
    expect(image?.body).not.toMatch(/\bmarkdown\b|\.revisions\.|\.users\.|loadCatalog|recordView|\.views\./);
    expect(image?.body).toMatch(/hasCurrentReference/);
    const target = callables(file).find((callable) => callable.name === "readSharedTarget");
    expect(target?.body).not.toMatch(/\bmarkdown\b|\.revisions\.|\.users\.|loadCatalog|recordView|\.views\./);
    const resolver = source.slice(source.indexOf("  private async resolveSharedTarget(")).split("\n  }")[0];
    expect(resolver).toContain("requireOpenLink");
    expect(resolver).not.toMatch(/\bmarkdown\b|\.revisions\.|\.users\.|loadCatalog|recordView|\.views\./);
  });

  it("a NAMED link is judged only against the signed-in caller's own id", () => {
    // Named-recipient share spec, deviation 7: the viewer id decides whose audience a NAMED link is
    // judged against, so it may only be `caller.identity.id` from `establishTrustedCaller()`.
    const viewerIndex: Record<string, number> = { getSharedForViewer: 1, sharedOpenTarget: 2, getSharedImage: 3 };
    const uses = ["src/server", "src/app", "src/components"].flatMap(filesUnder).flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return [...source.matchAll(/(?<![\w.])(getSharedForViewer|sharedOpenTarget|getSharedImage)\s*\(/g)]
        .filter((match) => !/(?:function|const)\s+$/.test(source.slice(0, match.index)))
        .map((match) => ({ file, source, name: match[1], args: topLevelArguments(parenthesised(source, (match.index ?? 0) + match[0].length - 1)) }));
    });
    expect(uses.length).toBeGreaterThanOrEqual(5);
    for (const { file, source, name, args } of uses) {
      const viewer = args[viewerIndex[name]];
      const where = `${file} ${name}`;
      if (viewer === undefined || viewer === "undefined") continue;
      expect(viewer, where).toMatch(/^\w+\.identity\.id$/);
      const owner = viewer.split(".")[0];
      if (name === "getSharedImage") {
        expect(source, where).toMatch(new RegExp(`workspaceHttp\\(async \\(\\w+, ${owner}\\) =>`));
        continue;
      }
      expect(source, where).toMatch(new RegExp(`const\\s*\\{[^}]*\\b${owner}\\b[^}]*\\}\\s*=\\s*await\\s+[^;]*\\bestablishTrustedCaller\\(\\)`));
    }
  });

  it("the viewer guard rejects an id taken from the request", () => {
    expect(topLevelArguments("token, searchParams.viewer, documentId")[1]).not.toMatch(/^\w+\.identity\.id$/);
    expect(topLevelArguments("token, fn(a, b), c")).toEqual(["token", "fn(a, b)", "c"]);
  });

  it("only the two image routes can request a shared image and neither reads bytes directly", () => {
    const callers = ["src/server", "src/app", "src/components"].flatMap(filesUnder)
      .filter(file => !file.endsWith(path.join("server", "share-read.ts")))
      .filter(file => /\bgetSharedImage\s*\(/.test(readFileSync(file, "utf8")));
    expect(callers).toEqual([
      path.join("src", "app", "api", "shares", "[token]", "assets", "[assetId]", "route.ts"),
      path.join("src", "app", "s", "[token]", "assets", "[assetId]", "route.ts"),
    ]);
    const direct = ["src/server", "src/app", "src/components"].flatMap(filesUnder)
      .filter(file => /\.assetStorage\.get\(/.test(readFileSync(file, "utf8")));
    expect(direct).toEqual([]);
  });

  it("review routes use services and never expose revision, tree or search repositories", () => {
    const routeFiles = filesUnder("src/app/api").filter((file) =>
      file.includes(`${path.sep}share-review${path.sep}`) || file.includes(`${path.sep}review-threads${path.sep}`),
    );
    expect(routeFiles.length).toBeGreaterThanOrEqual(8);
    for (const file of routeFiles) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/repositories|readShared|shareReadService|\.revisions\.|\.tree\.|\.search\./);
      expect(source).toMatch(/reviewHttp|reviewReadHttp|workspaceHttp|ownerReviewHttp/);
    }
  });

  it("an optional caller is offered by exactly one entry, the review query", () => {
    // The check above reads method bodies, and a body that delegates to a private
    // helper shows it nothing. So the entries that can run with no caller at all
    // are named here, whatever they go on to read.
    const optional = filesUnder("src/modules/knowledge/application")
      .flatMap(callables)
      .filter((callable) => namesCaller(callable.parameters) && !requiresCaller(callable.parameters))
      .map((callable) => `${path.basename(callable.file)}#${callable.name}`);
    expect(optional).toEqual(["document-review-service.ts#queryForLink"]);
  });

  it("every review entry but the query requires a trusted caller", () => {
    const methods = callables("src/modules/knowledge/application/document-review-service.ts");
    expect(methods.length).toBeGreaterThanOrEqual(7);
    const callerless = methods.filter((method) => !requiresCaller(method.parameters)).map((method) => method.name);
    expect(callerless).toEqual(["queryForLink"]);
  });

  it("every saved-share entry requires a trusted caller, including snapshot reads", () => {
    const methods = callables("src/modules/knowledge/application/saved-share-service.ts");
    expect(methods.length).toBeGreaterThanOrEqual(4);
    const callerless = methods.filter(method => !requiresCaller(method.parameters)).map(method => method.name);
    expect(callerless).toEqual([]);
  });

  it("only the review read boundary reaches the identity-free review service", () => {
    const callers = ["src/server", "src/app", "src/components"]
      .flatMap(filesUnder)
      .filter((file) => !file.endsWith(path.join("server", "composition.ts")))
      .filter((file) => /\breviewReadService\s*\(/.test(readFileSync(file, "utf8")));
    expect(callers).toEqual([path.join("src", "server", "review-http.ts")]);
  });

  it("reads a call at member indent as a call, not as a member", () => {
    const file = path.join(process.env.TMPDIR ?? "/tmp", `callables-self-check-${process.pid}.ts`);
    writeFileSync(
      file,
      "export async function save(caller: CallerContext) {\n  assertDocumentUnlocked(document);\n  return repositories.revisions.findCurrent(id);\n}\n\nexport async function leak(id: string): Promise<Doc> {\n  return repositories.revisions.findCurrent(id);\n}\n",
    );
    try {
      expect(callables(file).map((callable) => callable.name)).toEqual(["save", "leak"]);
    } finally {
      rmSync(file, { force: true });
    }
  });

  it("the guard tells a required caller from an optional one", () => {
    expect(requiresCaller("caller: CallerContext, token: string")).toBe(true);
    expect(requiresCaller("caller:CallerContext,input:{documentId:string}")).toBe(true);
    for (const parameters of [
      "caller: CallerContext | null, token: string",
      "caller: CallerContext | undefined",
      "caller?: CallerContext",
      "token: string",
      "",
      "token: string, { documentId, viewerId = null }: { documentId?: string; viewerId?: string | null } = {}",
    ]) {
      expect(requiresCaller(parameters), parameters).toBe(false);
    }
  });

});
