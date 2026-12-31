// Disposable container gate for migration 042 note images: run against a fresh or restored self-hosted stack.
// No credentials are logged. First run creates a synthetic note with an uploaded image, an active share link
// and a revoked share link; later runs verify the original bytes, external bookmarks, access and revocation.
// A mode-0600 temporary evidence file outside the database keeps the original URLs independent of restore.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

const { KH_SITE_PASSWORD, KH_COMPACT_URLS_ENABLED } = parseEnv(readFileSync(".env.self-hosted", "utf8"));
// Do not let an assertion print a malformed credential.
assert.equal(typeof KH_SITE_PASSWORD === "string" && /^[a-f0-9]{64}$/.test(KH_SITE_PASSWORD), true,
  "KH_SITE_PASSWORD in .env.self-hosted must be 64 lowercase hexadecimal characters.");
const origin = "http://127.0.0.1:" + (process.env.KH_PORT || 3000);
const authorization = "Basic " + Buffer.from("owner:" + KH_SITE_PASSWORD).toString("base64");
const headers = { authorization, origin, "content-type": "application/json" };
const get = (path) => fetch(origin + path, { headers });
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const title = "Container image restore gate";
const IMAGE_ALT = "Synthetic restore image";
const IMAGE_SHA = "Synthetic-Image-SHA256";
const IMAGE_SIZE = "Synthetic-Image-Bytes";
const ACTIVE_LABEL = "Container restore active";
const REVOKED_LABEL = "Container restore revoked";
const syntheticPng = () => Buffer.from(readFileSync(new URL("./note-image-restore.base64", import.meta.url), "utf8").trim(), "base64");

async function assertImageResponse(response, expected) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, expected.size);
  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) assert.equal(contentLength, String(expected.size));
  assert.equal(sha256(bytes), expected.sha256);
  return bytes;
}

async function readDocumentEvidence(documentId) {
  const exported = await get(`/api/documents/${documentId}/export`);
  assert.equal(exported.status, 200);
  const markdown = await exported.text();
  const image = markdown.match(/!\[[^\]]*\]\((\/api\/assets\/[0-9a-f-]{36})\)/);
  assert.ok(image, "the note should keep its managed image reference");
  const digest = markdown.match(new RegExp(`${IMAGE_SHA}: ([0-9a-f]{64})`));
  assert.ok(digest, "the note should keep its synthetic image digest");
  const size = markdown.match(new RegExp(`${IMAGE_SIZE}: (\\d+)`));
  assert.ok(size, "the note should keep its synthetic image byte length");
  return { imageUrl: image[1], assetId: image[1].slice("/api/assets/".length), sha256: digest[1], size: Number(size[1]) };
}

async function createImageNote(workspaceId) {
  const uploaded = await fetch(origin + `/api/workspaces/${workspaceId}/images`, {
    method: "POST",
    headers: { ...headers, "content-type": "image/png" },
    body: syntheticPng(),
  });
  assert.equal(uploaded.status, 201);
  const image = await uploaded.json();
  assert.match(image.url, /^\/api\/assets\/[0-9a-f-]{36}$/);
  const ownerImage = await get(image.url);
  assert.equal(ownerImage.status, 200);
  const bytes = Buffer.from(await ownerImage.arrayBuffer());
  assert.equal(bytes.length, image.sizeBytes);
  assert.equal(ownerImage.headers.get("content-type"), "image/webp");
  assert.equal(ownerImage.headers.get("cache-control"), "private, no-store");
  assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP");
  const digest = sha256(bytes);
  const created = await fetch(origin + `/api/workspaces/${workspaceId}/documents`, {
    headers,
    method: "POST",
    body: JSON.stringify({
      title,
      markdown: `A persistent note.\n\n![${IMAGE_ALT}](${image.url})\n\n${IMAGE_SHA}: ${digest}\n\n${IMAGE_SIZE}: ${bytes.length}`,
    }),
  });
  assert.equal(created.status, 201);
  const { sourceId, documentId } = await created.json();
  assert.ok(sourceId && documentId);
  const shareLink = async (label) => {
    const response = await fetch(origin + `/api/documents/${documentId}/share-links`, {
      headers,
      method: "POST",
      body: JSON.stringify({ label }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).link;
  };
  const active = await shareLink(ACTIVE_LABEL);
  const revoked = await shareLink(REVOKED_LABEL);
  assert.ok(active?.id && revoked?.id);
  const revoke = await fetch(origin + `/api/share-links/${revoked.id}/revoke`, { method: "POST", headers });
  assert.equal(revoke.status, 204);
  return { bookmark: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}`, imageUrl: image.url, sha256: digest, size: bytes.length,
    active: { id: active.id, path: active.path }, revoked: { id: revoked.id, path: revoked.path } };
}

assert.equal((await fetch(origin + "/api/health")).status, 200);
assert.equal((await fetch(origin + "/", { redirect: "manual" })).status, 401);
assert.equal((await fetch(origin + "/api/workspaces")).status, 401);
const workspaces = await get("/api/workspaces");
assert.equal(workspaces.status, 200);
const personal = (await workspaces.json()).items.find((item) => item.type === "PERSONAL");
assert.ok(personal?.id);
const [mode, fixture] = process.argv.slice(2);
assert.ok((mode === "--capture" || mode === "--verify") && fixture, "Usage: self-host-image-restore.mjs --capture|--verify EVIDENCE_FILE");
const original = mode === "--capture" ? await createImageNote(personal.id) : JSON.parse(readFileSync(fixture, "utf8"));
const bookmark = original.bookmark;
const documentId = bookmark.split("/").at(-1);
const compact = "/d/" + Buffer.from(documentId.replaceAll("-", ""), "hex").toString("base64url");
const legacy = ["false", "shares"].includes(process.env.KH_COMPACT_URLS_ENABLED ?? KH_COMPACT_URLS_ENABLED);
const evidence = await readDocumentEvidence(documentId);
assert.equal(evidence.imageUrl, original.imageUrl);
assert.equal(evidence.sha256, original.sha256);
assert.equal(evidence.size, original.size);
for (const path of [bookmark, compact]) {
  assert.equal((await fetch(origin + path, { redirect: "manual" })).status, 401);
  const note = await get(path);
  assert.equal(note.status, 200);
  assert.equal(new URL(note.url).pathname, legacy ? path : compact);
  const html = await note.text();
  assert.ok(html.includes(title));
  assert.ok(html.includes(`src="${evidence.imageUrl}"`), "the note should render its managed image");
}

// The owner reads the restored bytes, while an unauthenticated request cannot.
assert.equal((await fetch(origin + evidence.imageUrl)).status, 401);
await assertImageResponse(await get(evidence.imageUrl), evidence);

// Restoring a snapshot must keep both live access and an earlier revocation.
const listed = await get(`/api/documents/${documentId}/share-links`);
assert.equal(listed.status, 200);
const { links } = await listed.json();
const active = links.find((link) => link.label === ACTIVE_LABEL && link.active && link.revokedAt === null);
const revoked = links.find((link) => link.label === REVOKED_LABEL && !link.active && link.revokedAt !== null);
assert.ok(active, "the active image share link should survive restore and upgrade");
assert.ok(revoked, "the revoked image share link should remain revoked after restore and upgrade");
// Match the original identifiers and bookmarks, rather than rediscovering a
// newly generated share token from the restored DB. Never print these tokens.
assert.ok(active.id === original.active.id && active.path === original.active.path, "the original active share bookmark must survive");
assert.ok(revoked.id === original.revoked.id && revoked.path === original.revoked.path, "the original revoked share bookmark must survive");
const sharedImagePath = original.active.path + evidence.imageUrl.slice(4);
const sharedPage = await fetch(origin + original.active.path);
assert.equal(sharedPage.status, 200);
assert.ok((await sharedPage.text()).includes(sharedImagePath), "the shared page should render the image through its live link");
await assertImageResponse(await fetch(origin + sharedImagePath), evidence);
assert.equal((await fetch(origin + original.revoked.path + evidence.imageUrl.slice(4))).status, 404);
assert.equal((await fetch(origin + original.revoked.path)).status, 404);
await assertImageResponse(await get(evidence.imageUrl), evidence);

if (mode === "--capture") writeFileSync(fixture, JSON.stringify(original), { mode: 0o600 });
