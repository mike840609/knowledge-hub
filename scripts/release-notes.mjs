import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (file) => readFileSync(file, "utf8");
const { version } = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
const tag = `v${version}`;
assert.match(tag, /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.equal(process.argv[2], tag, "Tag must match package.json");
assert.equal(lock.version, version);
assert.equal(lock.packages[""].version, version);

const sections = read("CHANGELOG.md").split(/^## /m).slice(1);
assert.equal(sections[0]?.split("\n")[0], "Unreleased");
const [heading, ...body] = sections[1].split("\n");
// Historical changelog entries retain their original release links.
const repositories = ["linkwell", "knowledge-hub"];
assert.ok(repositories.some(name => heading.startsWith(`[${version}](https://github.com/mike840609/${name}/releases/tag/${tag})`)),
  "The newest changelog entry must match the tag");
const notes = body.join("\n").trim();
assert.ok(notes, "Release notes cannot be empty");
console.log(notes);
