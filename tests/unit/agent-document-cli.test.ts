import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, truncateSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHub, type Reply } from "./fake-hub";

const CLI = path.join(process.cwd(), "tools/knowledge-hub/bin/knowledge-hub.mjs");
const B1 = "0192f0a4-1b2c-7d3e-8f40-0000000000b1";
const B2 = "0192f0a4-1b2c-7d3e-8f40-0000000000b2";
const TOKEN = "khx_TEST-token-value-that-must-never-leak-0001";
const D1 = "0192f0a4-1b2c-7d3e-8f40-0000000000d1";
const D2 = "0192f0a4-1b2c-7d3e-8f40-0000000000d2";
const S1 = "0192f0a4-1b2c-7d3e-8f40-0000000000a1";
const R1 = "0192f0a4-1b2c-7d3e-8f40-0000000000e1";
const R2 = "0192f0a4-1b2c-7d3e-8f40-0000000000e2";
const R3 = "0192f0a4-1b2c-7d3e-8f40-0000000000e3";
const MAX_DOCUMENT_FILE_JSON_BYTES = 4 * 1024 * 1024;

const created = (revisionId = R1, documentId = D1): Reply => ({
  status: 201,
  body: { documentId, sourceId: S1, revisionId, revisionNo: 1, url: `/w/me/knowledge/${S1}/${documentId}` },
});
const patched = (revisionId: string, changed = true): Reply => ({
  status: 200,
  body: { documentId: D1, sourceId: S1, revisionId, revisionNo: 2, changed, url: `/w/me/knowledge/${S1}/${D1}` },
});
const error = (status: number, code: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  body: { error: { code, message: `${code} message`, ...extra } },
});

let hub: FakeHub;
let base: string;
let home: string;
let project: string;
let outputs: string[];

function run(args: string[], options: { cwd?: string; env?: Record<string, string> } = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: options.cwd ?? project,
      env: { NODE_ENV: "test", HOME: home, USERPROFILE: home, PATH: process.env.PATH ?? "", KNOWLEDGE_HUB_TIMEOUT_MS: "1500", ...options.env },
    });
    let out = "";
    child.stdout.on("data", (data) => { out += data; });
    child.stderr.on("data", (data) => { out += data; });
    child.stdin.end(TOKEN);
    child.on("close", (code) => {
      outputs.push(out);
      resolve({ code: code ?? -1, out });
    });
  });
}

const configure = (extra: string[] = [], target = hub, binding = B1) =>
  run(["configure", "--hub-url", target.url, "--binding-id", binding, "--allow-insecure-localhost", ...extra]);

const put = (name: string, text = "# Login redirect spec\n\nBody.\n") => {
  const file = path.join(project, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};
const body = (index = 0) => JSON.parse(hub.received[index].body.toString("utf8"));
const docRecords = () => {
  const root = path.join(home, ".local", "state", "knowledge-hub", "docs");
  if (!existsSync(root)) return [] as string[];
  return readdirSync(root).flatMap((dest) => readdirSync(path.join(root, dest)).map((name) => path.join(root, dest, name)));
};
const recorded = () => docRecords().map((file) => JSON.parse(readFileSync(file, "utf8")));

beforeEach(async () => {
  hub = new FakeHub();
  await hub.start();
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-doc-")));
  home = path.join(base, "home");
  project = path.join(base, "proj");
  mkdirSync(home);
  mkdirSync(path.join(project, ".git"), { recursive: true });
  outputs = [];
  await configure();
});

afterEach(async () => {
  await hub.stop();
  for (const output of outputs) expect(output).not.toContain(TOKEN);
  rmSync(base, { recursive: true, force: true });
});

describe("doc new", () => {
  it("posts the file, prints the full URL and ids, records the file and exits 0", async () => {
    const file = put("spec.md");
    hub.replies.push(created());
    const result = await run(["doc", "new", "--title", "Login redirect spec", "--file", "spec.md"]);
    expect(result.code).toBe(0);
    const [request] = hub.received;
    expect(request.method).toBe("POST");
    expect(request.url.pathname).toBe("/api/agent/agent-documents");
    expect(request.token).toBe(TOKEN);
    expect(body()).toEqual({ filename: "spec.md", title: "Login redirect spec", markdown: "# Login redirect spec\n\nBody.\n" });
    expect(result.out).toContain(`${hub.url}/w/me/knowledge/${S1}/${D1}`);
    expect(result.out).toContain(D1);
    expect(result.out).toContain(R1);
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R1 }]);
  });

  it("refuses a second new for a recorded file, naming the document, with no request", async () => {
    put("spec.md");
    hub.replies.push(created());
    await run(["doc", "new", "--file", "spec.md"]);
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(2);
    expect(hub.received).toHaveLength(1);
    expect(result.out).toContain(D1);
    expect(result.out).toContain("doc update --file spec.md");
  });

  it("sends no title key without --title; a 422 prints its message and exits 2", async () => {
    put("spec.md");
    hub.replies.push(error(422, "VALIDATION"));
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(2);
    expect(body()).not.toHaveProperty("title");
    expect(result.out).toContain("VALIDATION message");
    expect(recorded()).toEqual([]);
  });

  it("sends an empty --title on new and update, so the server refuses it instead of using the file's title", async () => {
    const file = put("spec.md");
    hub.replies.push(error(422, "INVALID_REQUEST"));
    const created = await run(["doc", "new", "--file", "spec.md", "--title", ""]);
    expect(created.code).toBe(2);
    expect(body(0)).toHaveProperty("title", "");
    expect(recorded()).toEqual([]);
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"])).code).toBe(0);
    hub.replies.push(error(422, "INVALID_REQUEST"));
    const updated = await run(["doc", "update", "--file", "spec.md", "--title", ""]);
    expect(updated.code).toBe(2);
    expect(body(1)).toHaveProperty("title", "");
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R1 }]);
  });

  it("accepts a name that merely starts with two dots", async () => {
    put("..notes/spec.md");
    hub.replies.push(created());
    expect((await run(["doc", "new", "--file", "..notes/spec.md"])).code).toBe(0);
  });

  it("refuses a non-.md file", async () => {
    put("spec.txt");
    const result = await run(["doc", "new", "--file", "spec.txt"]);
    expect(result.code).toBe(2);
    expect(hub.received).toHaveLength(0);
  });

  it("sends a file of exactly the JSON limit and refuses one byte more", async () => {
    put("max.md", "a".repeat(MAX_DOCUMENT_FILE_JSON_BYTES - 2));
    hub.replies.push(created());
    expect((await run(["doc", "new", "--file", "max.md"])).code).toBe(0);
    expect(hub.received).toHaveLength(1);
    put("over.md", "a".repeat(MAX_DOCUMENT_FILE_JSON_BYTES - 1));
    const over = await run(["doc", "new", "--file", "over.md"]);
    expect(over.code).toBe(2);
    expect(hub.received).toHaveLength(1);
  });

  it("refuses a file larger than the limit from its size, before reading it, and a FIFO without waiting", async () => {
    // Sparse: 64 MiB on paper, nothing on disk; the size alone refuses it.
    const big = path.join(project, "big.md");
    closeSync(openSync(big, "w"));
    truncateSync(big, 64 * 1024 * 1024);
    const large = await run(["doc", "new", "--file", "big.md"]);
    expect(large.code).toBe(2);
    expect(large.out).toContain("byte limit");
    // A FIFO named like a document: nothing ever writes to it, so a blocking read would hang the run.
    execFileSync("mkfifo", [path.join(project, "pipe.md")]);
    const fifo = await run(["doc", "new", "--file", "pipe.md"]);
    expect(fifo.code).toBe(2);
    expect(fifo.out).toContain("not a regular file");
    expect(hub.received).toHaveLength(0);
  });

  it("validates --agent locally", async () => {
    put("spec.md");
    const bad = await run(["doc", "new", "--file", "spec.md", "--agent", "Claude Code"]);
    expect(bad.code).toBe(2);
    expect(hub.received).toHaveLength(0);
    hub.replies.push(created());
    expect((await run(["doc", "new", "--file", "spec.md", "--agent", "codex"])).code).toBe(0);
    expect(body().agent).toBe("codex");
  });

  it("refuses a secret, naming the rule and not the text", async () => {
    put("spec.md", "key AKIAABCDEFGHIJKLMNOP here\n");
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(2);
    expect(result.out).toContain("aws-access-key-id");
    expect(result.out).not.toContain("AKIAABCDEFGHIJKLMNOP");
    expect(hub.received).toHaveLength(0);
  });

  it.each([["timeout" as Reply], [{ status: 503, body: {} } as Reply]])("exit 3 prints the file and the rerun step, and records nothing (%o)", async (reply) => {
    const file = put("spec.md");
    hub.replies.push(reply);
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(3);
    expect(result.out).toContain(file);
    expect(result.out).toContain("Run `doc new` again: if the first one was created it answers with that document as a candidate.");
    expect(recorded()).toEqual([]);
  });

  it("409 DUPLICATE_TITLE exits 4 with the candidates and the pull/attach step", async () => {
    put("spec.md");
    hub.replies.push(error(409, "DUPLICATE_TITLE", { candidates: [{ documentId: D1, title: "Login redirect spec", revisionId: R1 }, { documentId: D2, title: "Other", revisionId: R2 }] }));
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain(D1);
    expect(result.out).toContain("Login redirect spec");
    expect(result.out).toContain(D2);
    expect(result.out).toContain("knowledge-hub doc pull <id> --out <other path>");
    expect(result.out).toContain("knowledge-hub doc attach --doc <id> --base <revisionId> --file <path>");
    expect(result.out).toContain("--new-document");
    expect(result.out).not.toContain("knowledge-hub read");
    expect(recorded()).toEqual([]);
  });

  it("--new-document sends newDocument: true; without it the key is absent", async () => {
    put("spec.md");
    hub.replies.push(created());
    await run(["doc", "new", "--file", "spec.md", "--new-document"]);
    expect(body().newDocument).toBe(true);
    put("two.md");
    hub.replies.push(created(R2, D2));
    await run(["doc", "new", "--file", "two.md"]);
    expect(body(1)).not.toHaveProperty("newDocument");
  });
});

describe("document write failures", () => {
  it("prints the code on the first line of each 409 and exits 4", async () => {
    put("spec.md");
    hub.replies.push(error(409, "DUPLICATE_TITLE", { candidates: [] }));
    const dup = await run(["doc", "new", "--file", "spec.md"]);
    expect(dup.code).toBe(4);
    expect(dup.out.split("\n")[0]).toContain("(409 DUPLICATE_TITLE)");
    hub.replies.push(error(409, "SOURCE_ARCHIVED"));
    const source = await run(["doc", "new", "--file", "spec.md"]);
    expect(source.code).toBe(4);
    expect(source.out).toContain("The Agent Documents Source is archived (409 SOURCE_ARCHIVED). Restore it in Knowledge Hub (My Space → Agent Documents), then run the command again.");
    expect(recorded()).toEqual([]);
  });

  it("update: SOURCE_ARCHIVED, DOCUMENT_ARCHIVED and an unknown 409 each name their own cause", async () => {
    put("spec.md");
    await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"]);
    hub.replies.push(error(409, "SOURCE_ARCHIVED"));
    const source = await run(["doc", "update", "--file", "spec.md"]);
    expect(source.code).toBe(4);
    expect(source.out).toContain("Agent Documents Source is archived");
    expect(source.out).not.toContain("document is archived");
    hub.replies.push(error(409, "DOCUMENT_ARCHIVED"));
    const doc = await run(["doc", "update", "--file", "spec.md"]);
    expect(doc.code).toBe(4);
    expect(doc.out).toContain("This document is archived (409 DOCUMENT_ARCHIVED).");
    hub.replies.push(error(409, "SOMETHING_ELSE"));
    const other = await run(["doc", "update", "--file", "spec.md"]);
    expect(other.code).toBe(4);
    expect(other.out).toContain("409 SOMETHING_ELSE: SOMETHING_ELSE message");
    expect(other.out).not.toContain("archived");
  });

  it("update: DOCUMENT_LOCKED says the page is locked and how to unlock it, and is not retried", async () => {
    put("spec.md");
    await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"]);
    hub.replies.push(error(409, "DOCUMENT_LOCKED"));
    const locked = await run(["doc", "update", "--file", "spec.md"]);
    expect(locked.code).toBe(4);
    expect(locked.out).toContain("This document is locked in Knowledge Hub (409 DOCUMENT_LOCKED). Unlock it there");
    expect(locked.out).not.toContain("archived");
  });

  it("a write 413 exits 2", async () => {
    put("spec.md");
    hub.replies.push(error(413, "CONTENT_TOO_LARGE"));
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(2);
    expect(result.out).toContain("413");
  });

  it("a 422 prints its code and message and exits 2", async () => {
    put("spec.md");
    hub.replies.push(error(422, "INVALID_REQUEST"));
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(2);
    expect(result.out).toContain("422 INVALID_REQUEST: INVALID_REQUEST message");
  });

  it("refuses a file that is not valid UTF-8 before any request", async () => {
    const file = path.join(project, "bad.md");
    writeFileSync(file, Buffer.from([0x23, 0x20, 0xff, 0xfe, 0x0a]));
    const result = await run(["doc", "new", "--file", "bad.md"]);
    expect(result.code).toBe(2);
    expect(result.out).toContain("not valid UTF-8");
    expect(hub.received).toHaveLength(0);
  });

  it("an accepted write whose record cannot be saved prints the ids and the attach command, exit 4", async () => {
    put("first.md");
    put("spec.md");
    hub.replies.push(created(R1, D2));
    await run(["doc", "new", "--file", "first.md"]);
    // A file where the records folder belongs makes the save fail even for root.
    const [record] = docRecords();
    const dest = path.dirname(record);
    rmSync(dest, { recursive: true });
    writeFileSync(dest, "");
    hub.replies.push(created());
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain(D1);
    expect(result.out).toContain(R1);
    expect(result.out).toContain(`knowledge-hub doc attach --doc ${D1} --base ${R1} --file <path>`);
  });
});

describe("project boundary", () => {
  it("refuses files outside the project, symlinks out, and pull --out outside, with no request", async () => {
    writeFileSync(path.join(base, "outside.md"), "# Out\n");
    symlinkSync(path.join(base, "outside.md"), path.join(project, "link.md"));
    for (const args of [
      ["doc", "new", "--file", "../outside.md"],
      ["doc", "update", "--file", "../outside.md"],
      ["doc", "pull", D1, "--out", "../x.md"],
      ["doc", "new", "--file", "link.md"],
      ["doc", "update", "--file", "link.md"],
    ]) {
      const result = await run(args);
      expect(result.code, args.join(" ")).toBe(2);
    }
    expect(hub.received).toHaveLength(0);
  });

  it("a .git file (worktree) marks the root as a directory does", async () => {
    rmSync(path.join(project, ".git"), { recursive: true });
    writeFileSync(path.join(project, ".git"), "gitdir: elsewhere\n");
    mkdirSync(path.join(project, "sub"));
    put("ok.md");
    writeFileSync(path.join(base, "outside.md"), "# Out\n");
    const sub = path.join(project, "sub");
    expect((await run(["doc", "new", "--file", "../../outside.md"], { cwd: sub })).code).toBe(2);
    expect(hub.received).toHaveLength(0);
    hub.replies.push(created());
    expect((await run(["doc", "new", "--file", "../ok.md"], { cwd: sub })).code).toBe(0);
  });
});

describe("attach and update", () => {
  it("attach then update through the CLI sends the attached document and base", async () => {
    const file = put("spec.md");
    const attach = await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"]);
    expect(attach.code).toBe(0);
    expect(hub.received).toHaveLength(0);
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R1 }]);
    hub.replies.push(patched(R2));
    const update = await run(["doc", "update", "--file", "spec.md"]);
    expect(update.code).toBe(0);
    expect(hub.received[0].method).toBe("PATCH");
    expect(body()).toMatchObject({ documentId: D1, expectedCurrentRevisionId: R1, filename: "spec.md", markdown: "# Login redirect spec\n\nBody.\n" });
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R2 }]);
    expect(update.out).toContain(R2);
    const again = await run(["doc", "new", "--file", "spec.md"]);
    expect(again.code).toBe(2);
    expect(hub.received).toHaveLength(1);
  });

  it("attach refuses bad ids, a missing file, and another document unless --replace", async () => {
    put("spec.md");
    expect((await run(["doc", "attach", "--doc", "nope", "--base", R1, "--file", "spec.md"])).code).toBe(2);
    expect((await run(["doc", "attach", "--doc", D1, "--base", "nope", "--file", "spec.md"])).code).toBe(2);
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1])).code).toBe(2);
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "missing.md"])).code).toBe(2);
    put("notes.txt");
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "notes.txt"])).code).toBe(2);
    writeFileSync(path.join(base, "outside.md"), "# Out\n");
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "../outside.md"])).code).toBe(2);
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"])).code).toBe(0);
    const other = await run(["doc", "attach", "--doc", D2, "--base", R2, "--file", "spec.md"]);
    expect(other.code).toBe(2);
    expect(other.out).toContain(D1);
    expect((await run(["doc", "attach", "--doc", D2, "--base", R2, "--file", "spec.md", "--replace"])).code).toBe(0);
    expect(recorded()[0].documentId).toBe(D2);
    expect(hub.received).toHaveLength(0);
  });

  it("attach treats one document ID in any case as the same document, and records it in lower case", async () => {
    const file = put("spec.md");
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"])).code).toBe(0);
    expect((await run(["doc", "attach", "--doc", D1.toUpperCase(), "--base", R2.toUpperCase(), "--file", "spec.md"])).code).toBe(0);
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R2 }]);
    // A record written in upper case before this rule is still the same document.
    const [record] = docRecords();
    writeFileSync(record, JSON.stringify({ file, documentId: D1.toUpperCase(), revisionId: R2.toUpperCase() }));
    expect((await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md"])).code).toBe(0);
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R1 }]);
    expect(hub.received).toHaveLength(0);
  });

  it("keeps one record per file for the same document", async () => {
    const a = put("a/spec.md");
    const b = put("b/spec.md");
    await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "a/spec.md"]);
    await run(["doc", "attach", "--doc", D1, "--base", R2, "--file", "b/spec.md"]);
    hub.replies.push(patched(R3));
    expect((await run(["doc", "update", "--file", "a/spec.md"])).code).toBe(0);
    expect(body().expectedCurrentRevisionId).toBe(R1);
    const records = recorded();
    expect(records).toContainEqual({ file: a, documentId: D1, revisionId: R3 });
    expect(records).toContainEqual({ file: b, documentId: D1, revisionId: R2 });
  });

  it("does not see records after configure re-points the profile; new still uploads", async () => {
    put("spec.md");
    hub.replies.push(created());
    await run(["doc", "new", "--file", "spec.md"]);
    const other = new FakeHub();
    await other.start();
    try {
      await configure([], other);
      const update = await run(["doc", "update", "--file", "spec.md"]);
      expect(update.code).toBe(2);
      expect(update.out).toContain("doc attach");
      expect(other.received).toHaveLength(0);
      other.replies.push(created(R2, D2));
      expect((await run(["doc", "new", "--file", "spec.md"])).code).toBe(0);
      expect(other.received).toHaveLength(1);
      // Same Hub, another binding.
      await configure([], other, B2);
      other.received.length = 0;
      const again = await run(["doc", "update", "--file", "spec.md"]);
      expect(again.code).toBe(2);
      expect(other.received).toHaveLength(0);
    } finally {
      await other.stop();
    }
  });

  it("update --base overrides, --doc is an unknown flag, and the record follows the answer", async () => {
    const file = put("spec.md");
    hub.replies.push(created());
    await run(["doc", "new", "--file", "spec.md"]);
    hub.replies.push(patched(R2, false));
    const same = await run(["doc", "update", "--file", "spec.md", "--base", R3, "--title", "New"]);
    expect(same.code).toBe(0);
    expect(same.out).toContain("No change.");
    expect(body(1)).toMatchObject({ documentId: D1, expectedCurrentRevisionId: R3, title: "New" });
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R2 }]);
    const doc = await run(["doc", "update", "--file", "spec.md", "--doc", D2]);
    expect(doc.code).toBe(2);
    expect(hub.received).toHaveLength(2);
  });

  it("update with no record prints the list/pull/attach step, carrying --profile", async () => {
    put("other.md");
    const plain = await run(["doc", "update", "--file", "other.md"]);
    expect(plain.code).toBe(2);
    expect(plain.out).toContain("knowledge-hub doc list");
    expect(plain.out).toContain("knowledge-hub doc pull <id> --out <other path>");
    expect(plain.out).toContain("knowledge-hub doc attach --doc <id> --base <revisionId> --file <path>");
    expect(plain.out).not.toContain("knowledge-hub read");
    await configure(["--profile", "work"]);
    const work = await run(["doc", "update", "--file", "other.md", "--profile", "work"]);
    expect(work.out).toContain("knowledge-hub doc list --profile work");
    expect(work.out).toContain("knowledge-hub doc pull <id> --out <other path> --profile work");
    expect(work.out).toContain("--file <path> --profile work");
    put("spec.md");
    hub.replies.push(error(409, "DUPLICATE_TITLE", { candidates: [{ documentId: D1, title: "T", revisionId: R1 }] }));
    const dup = await run(["doc", "new", "--file", "spec.md", "--profile", "work"]);
    expect(dup.out).toContain("knowledge-hub doc pull <id> --out <other path> --profile work");
    expect(dup.out).toContain("--file <path> --profile work");
    await run(["doc", "attach", "--doc", D1, "--base", R1, "--file", "spec.md", "--profile", "work"]);
    hub.replies.push(error(409, "REVISION_CONFLICT"));
    const conflict = await run(["doc", "update", "--file", "spec.md", "--profile", "work"]);
    expect(conflict.out).toContain(`knowledge-hub doc pull ${D1} --out <other path> --profile work`);
  });

  it("REVISION_CONFLICT prints the pull-then-rerun step, keeps the record; the --base rerun records the new base", async () => {
    const file = put("spec.md");
    hub.replies.push(created());
    await run(["doc", "new", "--file", "spec.md"]);
    hub.replies.push(error(409, "REVISION_CONFLICT"));
    const conflict = await run(["doc", "update", "--file", "spec.md"]);
    expect(conflict.code).toBe(4);
    expect(conflict.out).toContain(`Run \`knowledge-hub doc pull ${D1} --out <other path>\`, bring the file up to date with it, then rerun with \`--base\` set to the \`revisionId\` it printed.`);
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R1 }]);
    hub.replies.push(patched(R3));
    expect((await run(["doc", "update", "--file", "spec.md", "--base", R2])).code).toBe(0);
    expect(body(2).expectedCurrentRevisionId).toBe(R2);
    expect(recorded()).toEqual([{ file, documentId: D1, revisionId: R3 }]);
  });

  it("an unreadable record exits 2 naming the file", async () => {
    put("spec.md");
    hub.replies.push(created());
    await run(["doc", "new", "--file", "spec.md"]);
    const [record] = docRecords();
    writeFileSync(record, "{not json");
    const result = await run(["doc", "update", "--file", "spec.md"]);
    expect(result.code).toBe(2);
    expect(result.out).toContain(record);
    expect(hub.received).toHaveLength(1);
  });
});

describe("pull, list, feedback", () => {
  it("pull writes the file byte for byte, prints the revision and records nothing", async () => {
    const text = "---\ntitle: T\n---\n# Héllo\n\n";
    hub.replies.push({ status: 200, body: { documentId: D1, revisionId: R2, revisionNo: 7, file: text } });
    const result = await run(["doc", "pull", D1, "--out", "pulled.md"]);
    expect(result.code).toBe(0);
    expect(hub.received[0].url.searchParams.get("id")).toBe(D1);
    expect(hub.received[0].url.searchParams.get("file")).toBe("1");
    expect(readFileSync(path.join(project, "pulled.md"), "utf8")).toBe(text);
    expect(result.out).toContain(R2);
    expect(result.out).toContain("7");
    expect(docRecords()).toEqual([]);
  });

  it("pull refuses an existing --out with no request, and bad positionals", async () => {
    put("pulled.md");
    expect((await run(["doc", "pull", D1, "--out", "pulled.md"])).code).toBe(2);
    expect((await run(["doc", "pull", "--out", "copy.md"])).code).toBe(2);
    expect((await run(["doc", "pull", D1, D2, "--out", "copy.md"])).code).toBe(2);
    expect((await run(["doc", "pull", D1])).code).toBe(2);
    expect((await run(["doc", "bogus"])).code).toBe(2);
    expect(hub.received).toHaveLength(0);
  });

  it("pull 404 points at doc list", async () => {
    hub.replies.push(error(404, "NOT_FOUND"));
    const result = await run(["doc", "pull", D1, "--out", "copy.md"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain("Check the document ID with `knowledge-hub doc list`.");
  });

  it("list prints the answer, and No documents. when empty", async () => {
    const documents = [{ documentId: D1, title: "T", revisionId: R1, revisionNo: 1, updatedAt: "2026-11-30T00:00:00.000Z" }];
    hub.replies.push({ status: 200, body: { documents, hasMore: false } });
    const result = await run(["doc", "list"]);
    expect(result.code).toBe(0);
    expect(hub.received[0].url.searchParams.get("list")).toBe("1");
    expect(JSON.parse(result.out)).toEqual({ documents, hasMore: false });
    hub.replies.push({ status: 200, body: { documents: [], hasMore: false } });
    const empty = await run(["doc", "list"]);
    expect(empty.out).toBe("No documents.\n");
    expect(empty.code).toBe(0);
  });

  it("list 404 says the Source is archived or unavailable, without pointing at doc list", async () => {
    hub.replies.push(error(404, "NOT_FOUND"));
    const result = await run(["doc", "list"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain("archived or unavailable");
    expect(result.out).not.toContain("doc list");
  });

  it("feedback requests ?id and ?id&all=1, prints JSON, and says No discussions.", async () => {
    const answer = { documentId: D1, revisionId: R1, threads: [{ threadId: "t1" }] };
    hub.replies.push({ status: 200, body: answer });
    const result = await run(["feedback", D1]);
    expect(result.code).toBe(0);
    expect(hub.received[0].url.searchParams.get("id")).toBe(D1);
    expect(hub.received[0].url.searchParams.has("all")).toBe(false);
    expect(JSON.parse(result.out)).toEqual(answer);
    hub.replies.push({ status: 200, body: { documentId: D1, revisionId: R1, threads: [] } });
    const all = await run(["feedback", D1, "--all"]);
    expect(hub.received[1].url.searchParams.get("all")).toBe("1");
    expect(all.out).toBe("No discussions.\n");
    expect(all.code).toBe(0);
  });

  it("feedback 404 and 413 say what to do", async () => {
    hub.replies.push(error(404, "NOT_FOUND"));
    const missing = await run(["feedback", D1]);
    expect(missing.out).toContain("Not found. Check the document ID with `knowledge-hub doc list`.");
    hub.replies.push(error(413, "TOO_LARGE"));
    const large = await run(["feedback", D1]);
    expect(large.out).toContain("resolve threads that are done");
    expect(large.out).not.toContain("without --all");
    hub.replies.push(error(413, "TOO_LARGE"));
    const largeAll = await run(["feedback", D1, "--all"]);
    expect(largeAll.out).toContain("or run it without --all");
    expect((await run(["feedback"])).code).toBe(2);
  });

  it("a 401 prints the rotate step and exits 4", async () => {
    put("spec.md");
    hub.replies.push(error(401, "CREDENTIAL_INVALID"));
    const result = await run(["doc", "new", "--file", "spec.md"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain(`knowledge-hub configure --rotate ${B1}`);
  });
});
