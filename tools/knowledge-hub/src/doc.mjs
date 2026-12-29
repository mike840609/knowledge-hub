import { printJson } from "./output.mjs";
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { decodeExportProfile, EXIT, printable, profileOption, Refusal } from "./export.mjs";
import { context, failure, request, untrusted } from "./read.mjs";
import { readCredential } from "./project-config.mjs";
import { secretRule } from "./secret-scan.mjs";
import { readDocRecord, sha256, StateError, writeDocRecord } from "./state.mjs";

// A local copy of MAX_DOCUMENT_FILE_JSON_BYTES in src/lib/markdown-limits.ts. A pre-check
// only: the server measures the re-serialized file and applies the body limit.
const MAX_DOCUMENT_FILE_JSON_BYTES = 4 * 1024 * 1024;
const AGENT = /^[a-z0-9-]{1,32}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value) => typeof value === "string";

/** Nearest ancestor of the working directory holding `.git` (directory or worktree file), else the working directory. */
function projectRoot() {
  const start = process.cwd();
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, ".git"))) return dir;
    if (path.dirname(dir) === dir) return start;
  }
}

/** Refuses a resolved path that leaves the project; `..notes` is a name, not a parent. */
function requireInside(resolved, shown) {
  const root = realpathSync(projectRoot());
  const rel = path.relative(root, resolved);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Refusal(`${printable(shown)} is outside the project (${root}); it was not read or written.`);
  }
}

function insideFile(file) {
  let resolved;
  try {
    resolved = realpathSync(path.resolve(file));
  } catch {
    throw new Refusal(`Cannot read ${printable(file)}.`);
  }
  requireInside(resolved, file);
  return resolved;
}

export const docDest = (project) => sha256(`${project.hubUrl}\n${project.bindingId}`);

function requireFile(flags, command) {
  if (!isString(flags.file)) throw new Refusal(`Use: knowledge-hub doc ${command} --file <path>`);
  return flags.file;
}

function agentOf(flags) {
  if (flags.agent === undefined) return undefined;
  if (!AGENT.test(flags.agent)) throw new Refusal("--agent must be 1 to 32 lowercase letters, digits or hyphens, for example codex.");
  return flags.agent;
}

/**
 * The file's bytes, checked on the open descriptor before anything is buffered: a regular file
 * (non-blocking open, so a FIFO answers at once instead of waiting for a writer) whose size cannot
 * exceed the cap, since the JSON encoding is never smaller than the bytes. Reads at most cap + 1.
 */
function readBounded(resolved, shown, tooLarge) {
  let fd;
  try {
    fd = openSync(resolved, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch {
    throw new Refusal(`Cannot read ${printable(shown)}.`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Refusal(`${printable(shown)} is not a regular file.`);
    if (stat.size > MAX_DOCUMENT_FILE_JSON_BYTES) throw tooLarge();
    const buffer = Buffer.alloc(MAX_DOCUMENT_FILE_JSON_BYTES + 1);
    let length = 0;
    for (let n; length < buffer.length && (n = readSync(fd, buffer, length, buffer.length - length, null)) > 0;) length += n;
    // The file grew after fstat.
    if (length > MAX_DOCUMENT_FILE_JSON_BYTES) throw tooLarge();
    return buffer.subarray(0, length);
  } finally {
    closeSync(fd);
  }
}

/** The file's text, held to the local pre-checks: `.md`, regular file, size, secrets. */
function readDocFile(project, resolved, shown) {
  if (path.extname(resolved).toLowerCase() !== ".md") throw new Refusal(`${printable(shown)} is not a .md file.`);
  const tooLarge = () => new Refusal(`${printable(shown)} is larger than the ${MAX_DOCUMENT_FILE_JSON_BYTES} byte limit once encoded as JSON. Shorten it and run again.`);
  const bytes = readBounded(resolved, shown, tooLarge);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Refusal(`${printable(shown)} is not valid UTF-8 text. Fix its encoding and run again.`);
  }
  if (Buffer.byteLength(JSON.stringify(text)) > MAX_DOCUMENT_FILE_JSON_BYTES) throw tooLarge();
  const rule = secretRule(text, readCredential(project.bindingId));
  if (rule) throw new Refusal(`${printable(shown)} was refused because it looks like it contains a secret (rule: ${rule}). Remove it and run again.`);
  return text;
}

const attachStep = (profile) =>
  `Find it with \`knowledge-hub doc list${profileOption(profile)}\`, run \`knowledge-hub doc pull <id> --out <other path>${profileOption(profile)}\`, bring the file up to date with it, then \`knowledge-hub doc attach --doc <id> --base <revisionId> --file <path>${profileOption(profile)}\`.`;

function docFailure(project, status, body, ctx) {
  const { profile, command, documentId } = ctx;
  const code = isString(body?.error?.code) ? body.error.code : "";
  if (status === 404) {
    console.error(command === "list"
      ? "The Agent Documents Source is archived or unavailable; check it in Knowledge Hub."
      : `Not found. Check the document ID with \`knowledge-hub doc list${profileOption(profile)}\`.`);
    return EXIT.ACTION;
  }
  if (status === 409 && code === "DUPLICATE_TITLE") {
    const candidates = Array.isArray(body?.error?.candidates) ? body.error.candidates.filter((c) => isObject(c) && isString(c.documentId)) : [];
    console.error("Knowledge Hub already has a document with this title (409 DUPLICATE_TITLE).");
    for (const c of candidates) console.error(`${printable(c.documentId)}\t${printable(c.title ?? "")}`);
    console.error(`If one of these is this file's document, run \`knowledge-hub doc pull <id> --out <other path>${profileOption(profile)}\`, bring the file up to date with it, then \`knowledge-hub doc attach --doc <id> --base <revisionId> --file <path>${profileOption(profile)}\`. If it is a different document, rerun with \`--new-document\`.`);
    return EXIT.ACTION;
  }
  if (status === 409 && code === "REVISION_CONFLICT") {
    console.error("The document changed in Knowledge Hub since this file's base revision (409 REVISION_CONFLICT).");
    console.error(`Run \`knowledge-hub doc pull ${documentId ? printable(documentId) : "<id>"} --out <other path>${profileOption(profile)}\`, bring the file up to date with it, then rerun with \`--base\` set to the \`revisionId\` it printed.`);
    return EXIT.ACTION;
  }
  if (status === 409 && code === "SOURCE_ARCHIVED") {
    console.error("The Agent Documents Source is archived (409 SOURCE_ARCHIVED). Restore it in Knowledge Hub (My Space → Agent Documents), then run the command again.");
    return EXIT.ACTION;
  }
  if (status === 409 && code === "DOCUMENT_ARCHIVED") {
    console.error("This document is archived (409 DOCUMENT_ARCHIVED). Restore it in Knowledge Hub, then run the command again.");
    return EXIT.ACTION;
  }
  if (status === 409 && code === "DOCUMENT_LOCKED") {
    console.error("This document is locked in Knowledge Hub (409 DOCUMENT_LOCKED). Unlock it there (the Locked chip under its title), then run the command again.");
    return EXIT.ACTION;
  }
  if (status === 409) {
    console.error(`409 ${printable(code || "UNKNOWN")}${isString(body?.error?.message) ? `: ${printable(body.error.message)}` : ""}`);
    return EXIT.ACTION;
  }
  if (status === 413) {
    console.error("Knowledge Hub refused the file as too large (413). Shorten it and run again.");
    return EXIT.REFUSED;
  }
  if (status === 422) {
    console.error(`Knowledge Hub refused the request (422${code ? ` ${printable(code)}` : ""}${isString(body?.error?.message) ? `: ${printable(body.error.message)}` : ""}).`);
    return EXIT.REFUSED;
  }
  const exit = failure(project, status, body, profile);
  if (command === "new" && exit === EXIT.RETRYABLE) {
    console.error(`File: ${ctx.file}`);
    console.error("Run `doc new` again: if the first one was created it answers with that document as a candidate.");
  }
  return exit;
}

const writeAnswer = (body, withChanged) => isObject(body)
  && isString(body.documentId) && isString(body.sourceId) && isString(body.revisionId)
  && typeof body.revisionNo === "number" && isString(body.url) && body.url.startsWith("/")
  && (!withChanged || typeof body.changed === "boolean");

/** The write was accepted; saving the local record may still fail, and the user must be told how to restore it. */
function recordOrReport(dest, record, profile) {
  try {
    writeDocRecord(dest, record);
    return EXIT.OK;
  } catch {
    console.error(`The write was accepted, but the local record could not be saved. Run \`knowledge-hub doc attach --doc ${printable(record.documentId)} --base ${printable(record.revisionId)} --file <path>${profileOption(profile)}\`.`);
    return EXIT.ACTION;
  }
}

/** Runs one subcommand body; local problems and unreadable records exit 2 with their message. */
async function guarded(flags, body) {
  try {
    flags = decodeExportProfile(flags);
    return await body(flags, context(flags));
  } catch (error) {
    if (error instanceof Refusal || error instanceof StateError) {
      console.error(error.message);
      return EXIT.REFUSED;
    }
    throw error;
  }
}

export const runDocNew = (flags) => guarded(flags, async (flags, project) => {
  const shown = requireFile(flags, "new");
  const agent = agentOf(flags);
  const resolved = insideFile(shown);
  const dest = docDest(project);
  const existing = readDocRecord(dest, resolved);
  if (existing) {
    throw new Refusal(`${printable(shown)} is already document ${existing.documentId}. Run \`knowledge-hub doc update --file ${printable(shown)}${profileOption(flags.profile)}\` instead.`);
  }
  const markdown = readDocFile(project, resolved, shown);
  const payload = {
    filename: path.basename(resolved),
    markdown,
    // An empty --title is sent, so the server refuses it rather than fall back to the file's title.
    ...(flags.title !== undefined ? { title: flags.title } : {}),
    ...(agent ? { agent } : {}),
    ...(flags["new-document"] ? { newDocument: true } : {}),
  };
  const { status, body } = await request(project, "POST", "/api/agent/agent-documents", payload);
  if (status !== 201) return docFailure(project, status, body, { profile: flags.profile, command: "new", file: resolved });
  if (!writeAnswer(body, false)) {
    const exit = untrusted();
    console.error(`File: ${resolved}`);
    console.error("Run `doc new` again: if the first one was created it answers with that document as a candidate.");
    return exit;
  }
  console.log(`Saved to Knowledge Hub: ${project.hubUrl}${printable(body.url)}`);
  console.log(`Document ID: ${printable(body.documentId)}`);
  console.log(`Source ID: ${printable(body.sourceId)}`);
  console.log(`Revision ID: ${printable(body.revisionId)}`);
  return recordOrReport(dest, { file: resolved, documentId: body.documentId, revisionId: body.revisionId }, flags.profile);
});

export const runDocUpdate = (flags) => guarded(flags, async (flags, project) => {
  const shown = requireFile(flags, "update");
  const agent = agentOf(flags);
  if (flags.base !== undefined && !ID.test(flags.base)) throw new Refusal("--base must be a revision ID.");
  const resolved = insideFile(shown);
  const dest = docDest(project);
  const record = readDocRecord(dest, resolved);
  if (!record) throw new Refusal(`No document is recorded on this machine for this file. ${attachStep(flags.profile)}`);
  const markdown = readDocFile(project, resolved, shown);
  const payload = {
    documentId: record.documentId,
    expectedCurrentRevisionId: flags.base ?? record.revisionId,
    filename: path.basename(resolved),
    ...(flags.title !== undefined ? { title: flags.title } : {}),
    markdown,
    ...(agent ? { agent } : {}),
  };
  const { status, body } = await request(project, "PATCH", "/api/agent/agent-documents", payload);
  if (status !== 200) return docFailure(project, status, body, { profile: flags.profile, command: "update", documentId: record.documentId });
  if (!writeAnswer(body, true)) return untrusted();
  console.log(`Document: ${project.hubUrl}${printable(body.url)}`);
  console.log(`Document ID: ${printable(body.documentId)}`);
  console.log(`Revision ID: ${printable(body.revisionId)}`);
  console.log(`Revision number: ${body.revisionNo}`);
  if (!body.changed) console.log("No change.");
  return recordOrReport(dest, { file: resolved, documentId: record.documentId, revisionId: body.revisionId }, flags.profile);
});

export const runDocAttach = (flags) => guarded(flags, async (flags, project) => {
  if (!isString(flags.doc) || !ID.test(flags.doc)) throw new Refusal("--doc must be a document ID.");
  if (!isString(flags.base) || !ID.test(flags.base)) throw new Refusal("--base must be a revision ID.");
  const shown = requireFile(flags, "attach");
  const file = insideFile(shown);
  if (path.extname(file).toLowerCase() !== ".md") throw new Refusal(`${printable(shown)} is not a .md file.`);
  try {
    accessSync(file, constants.R_OK);
  } catch {
    throw new Refusal(`Cannot read ${printable(shown)}.`);
  }
  // One UUID in any case is one document: compare and record in lower case.
  const documentId = flags.doc.toLowerCase();
  const revisionId = flags.base.toLowerCase();
  const dest = docDest(project);
  const existing = readDocRecord(dest, file);
  if (existing && existing.documentId.toLowerCase() !== documentId && !flags.replace) {
    throw new Refusal(`${printable(shown)} is already attached to document ${existing.documentId}. Add --replace to attach it to ${documentId} instead.`);
  }
  writeDocRecord(dest, { file, documentId, revisionId });
  console.log(`Attached ${file} to document ${documentId} at revision ${revisionId}. Nothing was sent.`);
  return EXIT.OK;
});

export const runDocPull = (flags, documentId) => guarded(flags, async (flags, project) => {
  if (!isString(flags.out)) throw new Refusal("Use: knowledge-hub doc pull <documentId> --out <path>");
  const out = path.resolve(flags.out);
  try {
    lstatSync(out);
    throw new Refusal(`${printable(flags.out)} already exists; it was not overwritten.`);
  } catch (error) {
    if (error instanceof Refusal) throw error;
  }
  let parent;
  try {
    parent = realpathSync(path.dirname(out));
  } catch {
    throw new Refusal(`The folder for ${printable(flags.out)} does not exist.`);
  }
  requireInside(path.join(parent, path.basename(out)), flags.out);
  const query = new URLSearchParams({ id: documentId, file: "1" });
  const { status, body } = await request(project, "GET", `/api/agent/agent-documents?${query}`);
  if (status !== 200) return docFailure(project, status, body, { profile: flags.profile, command: "pull" });
  if (!isObject(body) || !isString(body.documentId) || !isString(body.revisionId) || typeof body.revisionNo !== "number" || !isString(body.file)) return untrusted();
  try {
    writeFileSync(path.join(parent, path.basename(out)), body.file, { flag: "wx" });
  } catch {
    throw new Refusal(`${printable(flags.out)} could not be created; it may already exist.`);
  }
  console.log(`Wrote ${flags.out}`);
  console.log(`Revision ID: ${printable(body.revisionId)}`);
  console.log(`Revision number: ${body.revisionNo}`);
  return EXIT.OK;
});

export const runDocList = (flags) => guarded(flags, async (flags, project) => {
  const { status, body } = await request(project, "GET", "/api/agent/agent-documents?list=1");
  if (status !== 200) return docFailure(project, status, body, { profile: flags.profile, command: "list" });
  if (!isObject(body) || !Array.isArray(body.documents) || typeof body.hasMore !== "boolean") return untrusted();
  if (flags.json) {
    if (!body.documents.every(doc => isObject(doc) && isString(doc.documentId) && isString(doc.title)
      && isString(doc.revisionId) && Number.isInteger(doc.revisionNo) && isString(doc.updatedAt))) return untrusted();
    const documents = body.documents.map(({ documentId, title, revisionId, revisionNo, updatedAt }) =>
      ({ documentId, title, revisionId, revisionNo, updatedAt }));
    printJson({ documents, hasMore: body.hasMore });
  } else console.log(body.documents.length === 0 ? "No documents." : JSON.stringify(body, null, 2));
  return EXIT.OK;
});
