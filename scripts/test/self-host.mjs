// Exercise the production server with a synthetic note. Never log credentials.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const { KH_SITE_PASSWORD, KH_COMPACT_URLS_ENABLED } = parseEnv(readFileSync(".env.self-hosted", "utf8"));
assert.match(KH_SITE_PASSWORD, /^[a-f0-9]{64}$/);
const origin = "http://127.0.0.1:" + (process.env.KH_PORT || 3000);
const authorization = "Basic " + Buffer.from("owner:" + KH_SITE_PASSWORD).toString("base64");
const headers = { authorization, origin, "content-type": "application/json" };
const get = (path) => fetch(origin + path, { headers });

assert.equal((await fetch(origin + "/api/health")).status, 200);
assert.equal((await fetch(origin + "/", { redirect: "manual" })).status, 401);
assert.equal((await fetch(origin + "/api/workspaces")).status, 401);
const workspaces = await get("/api/workspaces");
assert.equal(workspaces.status, 200);
const personal = (await workspaces.json()).items.find((item) => item.type === "PERSONAL");
assert.ok(personal?.id);
const title = "Container smoke test";
let bookmark = process.argv[2];
if (!bookmark) {
  const created = await fetch(origin + "/api/workspaces/" + personal.id + "/documents", {
    headers, method: "POST", body: JSON.stringify({ title, markdown: "A persistent note." }),
  });
  assert.equal(created.status, 201);
  const { sourceId, documentId } = await created.json();
  assert.ok(sourceId && documentId);
  bookmark = `/w/${personal.id}/knowledge/${sourceId}/${documentId}`;
}

const documentId = bookmark.split("/").at(-1);
const compact = "/d/" + Buffer.from(documentId.replaceAll("-", ""), "hex").toString("base64url");
const legacy = ["false", "shares"].includes(process.env.KH_COMPACT_URLS_ENABLED ?? KH_COMPACT_URLS_ENABLED);
for (const path of [bookmark, compact]) {
  assert.equal((await fetch(origin + path, { redirect: "manual" })).status, 401);
  const note = await get(path);
  assert.equal(note.status, 200);
  assert.equal(new URL(note.url).pathname, legacy ? path : compact);
  assert.ok((await note.text()).includes(title));
}
// Use a legacy bookmark for the restart and backup/restore checks.
if (!process.argv[2]) console.log(bookmark);
