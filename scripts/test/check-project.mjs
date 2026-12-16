import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import { parse } from "yaml";

const read = path => readFileSync(path, "utf8");
function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

const pinned = read(".node-version").trim();
const container = JSON.parse(read(".devcontainer/devcontainer.json"));
if (container.features["ghcr.io/devcontainers/features/node:1"].version !== pinned) {
  fail("Update the Dev Container Node version to match .node-version");
}

// npm ci checks the npm lock. Check the direct requirements in both files
// without installing a second dependency tree or requiring pnpm in CI.
const manifest = JSON.parse(read("package.json"));
const npm = JSON.parse(read("package-lock.json")).packages[""];
const pnpm = parse(read("pnpm-lock.yaml")).importers["."];
for (const group of ["dependencies", "devDependencies", "optionalDependencies"]) {
  const specs = Object.fromEntries(Object.entries(pnpm[group] ?? {}).map(([name, entry]) => [name, entry.specifier]));
  if (!isDeepStrictEqual(manifest[group] ?? {}, npm[group] ?? {})) fail(`Refresh ${group} in package-lock.json`);
  if (!isDeepStrictEqual(manifest[group] ?? {}, specs)) fail(`Refresh ${group} in pnpm-lock.yaml`);
}

// Historical plans and screenshot archives describe previous versions.
const parser = unified().use(remarkParse).use(remarkGfm);
let checked = 0;
for (const dir of [".", "docs", "docs/development", "docs/operations", "docs/migration"]) {
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).filter(name => name.endsWith(".md"))) {
    const file = join(dir, name);
    visit(parser.parse(read(file)), ["link", "image", "definition"], node => {
      // Check local targets only. The viewer owns fragments and site routes.
      const path = node.url.split(/[?#]/, 1)[0];
      if (!path || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(path)) return;
      const location = `${file}:${node.position.start.line}`;
      try {
        const target = normalize(join(dirname(file), decodeURIComponent(path)));
        if (target === ".." || target.startsWith("../") || !existsSync(target)) {
          fail(`${location} missing local target ${node.url}`);
        }
        checked++;
      } catch {
        fail(`${location} invalid local URL ${node.url}`);
      }
    });
  }
}
if (!process.exitCode) console.log(`Checked the Node pin, direct dependencies and ${checked} local documentation links.`);
