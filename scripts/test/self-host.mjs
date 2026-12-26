// Exercise the production server with a synthetic note. Never log credentials.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const { KH_SITE_PASSWORD } = parseEnv(readFileSync(".env.self-hosted", "utf8"));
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
if (process.argv[2]) {
  const note = await get(process.argv[2]);
  assert.equal(note.status, 200);
  assert.ok((await note.text()).includes(title));
} else {
  const created = await fetch(origin + "/api/workspaces/" + personal.id + "/documents", {
    headers, method: "POST", body: JSON.stringify({ title, markdown: "A persistent note." }),
  });
  assert.equal(created.status, 201);
  const { sourceId, documentId } = await created.json();
  assert.ok(sourceId && documentId);
  const compact = "/d/" + Buffer.from(documentId.replaceAll("-", ""), "hex").toString("base64url");
  assert.equal((await fetch(origin + compact, { redirect: "manual" })).status, 401);
  const note = await get(compact);
  assert.equal(note.status, 200);
  assert.equal(new URL(note.url).pathname, compact);
  assert.ok((await note.text()).includes(title));
  // Use a legacy bookmark for the restart and backup/restore checks.
  console.log(`/w/${personal.id}/knowledge/${sourceId}/${documentId}`);
}
