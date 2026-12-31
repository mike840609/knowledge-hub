// Exercise the bundled self-hosted link index repair against disposable data.
// Never log credentials.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const args = process.argv.slice(2);
assert.ok(
  args.length === 0 ||
    (args.length === 1 && args[0] === "--prepare") ||
    (args.length === 2 && args[0] === "--verify"),
  "Usage: self-host-reindex.mjs [--prepare | --verify <documentId>]",
);
const [mode, documentIdArg] = args;

const { KH_SITE_PASSWORD } = parseEnv(readFileSync(".env.self-hosted", "utf8"));
assert.equal(typeof KH_SITE_PASSWORD === "string" && /^[a-f0-9]{64}$/.test(KH_SITE_PASSWORD), true, "KH_SITE_PASSWORD must be a valid synthetic Compose password");
const origin = "http://127.0.0.1:" + (process.env.KH_PORT || 3000);
const authorization = "Basic " + Buffer.from("owner:" + KH_SITE_PASSWORD).toString("base64");
const headers = { authorization, origin, "content-type": "application/json" };

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  return result;
}

function sql(statement) {
  const result = run("bash", ["scripts/self-host.sh", "compose", "exec", "-T", "db", "sh", "-ec", `
    export MYSQL_PWD="$MARIADB_PASSWORD"
    exec mariadb --batch --skip-column-names --user="$MARIADB_USER" "$MARIADB_DATABASE"
  `], { input: statement });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// The runtime image must carry a runnable entrypoint, not just a copied source file.
function checkRuntime() {
  const help = run("bash", ["scripts/self-host.sh", "compose", "exec", "-T", "app", "node", "reindex.mjs", "--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Indexes the links of every document/);
}

async function prepareStaleDocument() {
  const workspaces = await fetch(origin + "/api/workspaces", { headers });
  assert.equal(workspaces.status, 200);
  const personal = (await workspaces.json()).items.find((item) => item.type === "PERSONAL");
  assert.ok(personal?.id);
  const created = await fetch(origin + "/api/workspaces/" + personal.id + "/documents", {
    headers,
    method: "POST",
    body: JSON.stringify({ title: "Reindex smoke test", markdown: "See [note](notes/b&#37;2Emd#top)." }),
  });
  assert.equal(created.status, 201);
  const { documentId } = await created.json();
  assert.match(documentId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

  // Reproduce the pre-fix state: a version-2 index row with no edges, in a disposable DB.
  sql(`
    DELETE FROM knowledge_document_links WHERE document_id = '${documentId}';
    UPDATE knowledge_link_index SET extractor_version = 2, link_count = 0 WHERE document_id = '${documentId}';
  `);
  assert.equal(
    sql(`SELECT COUNT(*), MIN(extractor_version), MAX(link_count) FROM knowledge_link_index WHERE document_id = '${documentId}'`),
    "1\t2\t0",
  );
  assert.equal(sql(`SELECT COUNT(*) FROM knowledge_document_links WHERE document_id = '${documentId}'`), "0");
  return documentId;
}

function verifyRepaired(documentId) {
  assert.match(documentId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  const currentRevision = sql(`SELECT current_revision_id FROM knowledge_documents WHERE id = '${documentId}'`);
  const indexRows = sql(`SELECT revision_id, extractor_version, link_count FROM knowledge_link_index WHERE document_id = '${documentId}'`);
  assert.equal(indexRows, `${currentRevision}\t3\t1`);
  const edgeRows = sql(`
    SELECT ordinal, link_kind, target_text, COALESCE(target_fragment, ''), COALESCE(display_text, ''), line_no
    FROM knowledge_document_links WHERE document_id = '${documentId}' ORDER BY ordinal
  `);
  assert.equal(edgeRows, "0\tPATH\tnotes/b.md\ttop\tnote\t1");

  const snapshot = () => sql(`
    SELECT document_id, revision_id, extractor_version, link_count
    FROM knowledge_link_index WHERE document_id = '${documentId}';
    SELECT ordinal, link_kind, target_text, target_fragment, display_text, line_no
    FROM knowledge_document_links WHERE document_id = '${documentId}' ORDER BY ordinal;
  `);
  const beforeSecondRun = snapshot();
  const second = run("make", ["reindex-links"]);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /Link index up to date: 0 document\(s\) indexed, 0 skipped\./);
  assert.doesNotMatch(second.stderr, /failed and still stale/);
  assert.equal(snapshot(), beforeSecondRun);
}

async function manualRepair() {
  const documentId = await prepareStaleDocument();
  const first = run("make", ["reindex-links"]);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Link index up to date: [1-9]\d* document\(s\) indexed, 0 skipped\./);
  assert.doesNotMatch(first.stderr, /failed and still stale/);
  verifyRepaired(documentId);
  console.log("Self-hosted link reindex repaired a stale v2 mixed entity/percent-encoded link, reached extractor v3, and stayed idempotent.");
}

if (mode === "--prepare") {
  const documentId = await prepareStaleDocument();
  console.log(documentId);
} else if (mode === "--verify") {
  checkRuntime();
  verifyRepaired(documentIdArg);
} else {
  checkRuntime();
  await manualRepair();
}
