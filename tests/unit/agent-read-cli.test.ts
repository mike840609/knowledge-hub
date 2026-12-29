import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHub } from "./fake-hub";

const CLI = path.join(process.cwd(), "tools/knowledge-hub/bin/knowledge-hub.mjs");
const B1 = "0192f0a4-1b2c-7d3e-8f40-0000000000b1";
const TOKEN = "khx_TEST-token-value-that-must-never-leak-0001";

const hits = (items: Record<string, unknown>[], hasMore = false) => ({ status: 200, body: { kind: "documents", hits: items, hasMore } });
const error = (status: number, code: string, extra: Record<string, unknown> = {}) => ({ status, body: { error: { code, message: `${code} message`, ...extra } } });
const hit = (id: string, title: string, sourcePath: string | null, snippet: string) => ({ id, title, path: sourcePath, snippet });

let hub: FakeHub;
let home: string;
let project: string;
let outputs: string[];

function run(args: string[], options: { stdin?: string } = {}): Promise<{ code: number; out: string; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [CLI, ...args], {
      cwd: project,
      env: { NODE_ENV: "test", HOME: home, USERPROFILE: home, PATH: process.env.PATH ?? "", KNOWLEDGE_HUB_TIMEOUT_MS: "1500" },
    });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", (data) => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", (data) => { stderr += data; });
    child.stdin.end(options.stdin ?? "");
    child.on("close", (code) => {
      const out = stdout + stderr;
      outputs.push(out);
      resolve({ code: code ?? -1, out, stdout, stderr });
    });
  });
}

const configure = (extra: string[] = [], stdin = TOKEN) =>
  run(["configure", "--hub-url", hub.url, "--binding-id", B1, "--allow-insecure-localhost", ...extra], { stdin });

beforeEach(async () => {
  hub = new FakeHub();
  await hub.start();
  home = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-home-")));
  project = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-project-")));
  outputs = [];
});

afterEach(async () => {
  await hub.stop();
  // The token never leaves the credential file: not in output or arguments.
  for (const output of outputs) expect(output).not.toContain(TOKEN);
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

describe("search", () => {
  beforeEach(async () => { await configure(); });

  it("search prints one hit per two lines and exits 0", async () => {
    hub.replies.push(hits([
      hit("doc-1", "Auth flow", "architecture/auth.md", "How sign-in works."),
      hit("doc-2", "Tasks", null, "A task."),
    ]));
    const result = await run(["search", "auth", "flow"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(
      "doc-1\tarchitecture/auth.md\tAuth flow\n    How sign-in works.\n" +
        "doc-2\t-\tTasks\n    A task.\n",
    );
    expect(hub.received[0].method).toBe("GET");
    expect(hub.received[0].url.searchParams.get("kind")).toBe("documents");
  });

  it("search with no hits prints 'No results.' and exits 0", async () => {
    hub.replies.push(hits([]));
    const result = await run(["search", "nothing"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe("No results.\n");
  });

  it("search sends q, kind=tasks with --tasks, the token header, and no body", async () => {
    hub.replies.push({ status: 200, body: { kind: "tasks", hits: [], hasMore: false } });
    const result = await run(["search", "--tasks", "auth", "flow"]);
    expect(result.code).toBe(0);
    const [request] = hub.received;
    expect(request.method).toBe("GET");
    expect(request.url.pathname).toBe("/api/agent/search");
    expect(request.url.searchParams.get("q")).toBe("auth flow");
    expect(request.url.searchParams.get("kind")).toBe("tasks");
    expect(request.token).toBe(TOKEN);
    expect(request.body).toHaveLength(0);
  });

  it("search replaces control characters in title, path and snippet with ?", async () => {
    hub.replies.push(hits([hit("doc-1", "a\u001b[2Jb", "p\u0007ath", "s\u009bnippet")]));
    const result = await run(["search", "auth"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("a?[2Jb");
    expect(result.out).toContain("p?ath");
    expect(result.out).toContain("s?nippet");
    expect(result.out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
  });

  it("search prints the hasMore line last", async () => {
    hub.replies.push(hits([hit("doc-1", "Auth", null, "One.")], true));
    const result = await run(["search", "auth"]);
    expect(result.code).toBe(0);
    expect(result.out.endsWith("More results exist. Narrow the search.\n")).toBe(true);
  });
});

describe("read", () => {
  beforeEach(async () => { await configure(); });

  it("read prints the markdown byte for byte", async () => {
    const markdown = "# Auth\n\nSign in — 中文.\n";
    hub.replies.push({ status: 200, body: { documentId: "doc-1", markdown } });
    const result = await run(["read", "architecture/auth.md"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(markdown);
    expect(hub.received[0].method).toBe("GET");
    expect(hub.received[0].url.pathname).toBe("/api/agent/documents");
    expect(hub.received[0].url.searchParams.get("ref")).toBe("architecture/auth.md");
    expect(hub.received[0].token).toBe(TOKEN);
    expect(hub.received[0].body).toHaveLength(0);
  });

  it("read strips control characters, so a hostile document cannot drive the terminal", async () => {
    const markdown = "# Title\n\x1b]0;x\x07red \x1b[31mtext\x1b[0m\n";
    hub.replies.push({ status: 200, body: { documentId: "doc-1", markdown } });
    const result = await run(["read", "architecture/auth.md"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe("# Title\n]0;xred [31mtext[0m\n");
    expect(result.out).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/);
  });

  it("read keeps tabs, newlines, CJK text and emoji byte-identical", async () => {
    const markdown = "A\tB\n\n中文 😀\r\nend\n";
    hub.replies.push({ status: 200, body: { documentId: "doc-1", markdown } });
    const result = await run(["read", "architecture/auth.md"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(markdown);
  });

  it("reads only the selected documents in one ordered request, including paths that look like flags", async () => {
    const ids = [B1, "0192f0a4-1b2c-7d3e-8f40-0000000000b2", "0192f0a4-1b2c-7d3e-8f40-0000000000b3"];
    const refs = ["設計/A & B.md", B1.toUpperCase(), "--task"];
    hub.replies.push({ status: 200, body: { documentIds: [ids[1], B1, ids[2]], markdown: "# One\n\u001bTwo\nThree" } });
    const result = await run(["read", "--batch", "--", ...refs]);
    expect(result.code).toBe(0);
    expect(result.out).toBe("# One\nTwo\nThree");
    expect(hub.received).toHaveLength(1);
    expect(hub.received[0].method).toBe("GET");
    expect(hub.received[0].url.pathname).toBe("/api/agent/documents");
    expect(hub.received[0].url.searchParams.getAll("ref")).toEqual(refs);
    expect(hub.received[0].token).toBe(TOKEN);
  });

  it("rejects a partial, duplicate, mismatched or old-server answer without displaying any content", async () => {
    const second = "0192f0a4-1b2c-7d3e-8f40-0000000000b2";
    for (const documentIds of [undefined, [B1], [B1, B1.toUpperCase()], [second, B1], [B1, ""]]) {
      hub.replies.push({ status: 200, body: { documentId: B1, documentIds, markdown: "PARTIAL" } });
      const result = await run(["read", "--batch", B1, "b.md"]);
      expect(result.code).toBe(3);
      expect(result.out).not.toContain("PARTIAL");
      if (!documentIds) expect(result.stderr).toContain("--batch");
    }
    expect(hub.received).toHaveLength(5);
  });

  it("rejects unsafe or out-of-bounds batches locally", async () => {
    for (const args of [["a"], ["a", ""], ["a", "a"], [B1, B1.toUpperCase()], ["a", "b", "--task"],
      ["a", "x".repeat(1025)], Array.from({ length: 21 }, (_, i) => String(i))]) {
      expect((await run(["read", "--batch", ...args])).code).toBe(2);
    }
    expect(hub.received).toHaveLength(0);
  });

  it("does not retry individual documents when a selection fails", async () => {
    for (const status of [404, 413, 414, 431]) {
      hub.replies.push(error(status, "FAILURE"));
      const result = await run(["read", "--batch", "a.md", "b.md"]);
      expect(result.code).toBe(4);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain("--task");
      if (status === 414 || status === 431) expect(result.stderr).toContain("document IDs");
    }
    expect(hub.received).toHaveLength(4);
  });

  it("read --task prints the Task Result as JSON", async () => {
    const task = { taskResultId: "tr-1", revisionNo: 3, content: { title: "T", summary: "S" }, references: [] };
    hub.replies.push({ status: 200, body: task });
    const result = await run(["read", "tr-1", "--task"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(`${JSON.stringify(task, null, 2)}\n`);
    expect(hub.received[0].url.pathname).toBe("/api/agent/tasks");
    expect(hub.received[0].url.searchParams.get("id")).toBe("tr-1");
  });

  it("read on 404 exits 4 and names --task; with --task names dropping it", async () => {
    hub.replies.push(error(404, "NOT_FOUND"));
    const document = await run(["read", "missing.md"]);
    expect(document.code).toBe(4);
    expect(document.out).toContain("Not found. If this is a Task Result ID, add --task.");

    hub.replies.push(error(404, "NOT_FOUND"));
    const task = await run(["read", "missing-id", "--task"]);
    expect(task.code).toBe(4);
    expect(task.out).toContain("Not found. If this is a document ID, drop --task.");
  });

  it("read on 409 exits 4 and prints a read command per candidate", async () => {
    hub.replies.push(error(409, "AMBIGUOUS", { candidateDocumentIds: ["doc-a", "doc-b"] }));
    const result = await run(["read", "dup.md"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain("knowledge-hub read doc-a");
    expect(result.out).toContain("knowledge-hub read doc-b");
  });

  it("keeps --profile in the 409 read hints", async () => {
    await configure(["--profile", "team"]);
    hub.replies.push(error(409, "AMBIGUOUS", { candidateDocumentIds: ["doc-a", "doc-b"] }));
    const result = await run(["read", "dup.md", "--profile", "team"]);
    expect(result.code).toBe(4);
    expect(result.out).toContain("knowledge-hub read doc-a --profile team");
    expect(result.out).toContain("knowledge-hub read doc-b --profile team");
  });
});

describe("machine-readable CLI", () => {
  beforeEach(async () => { await configure(); });

  it("search --json emits only the documented fields, preserving escaped data and hasMore", async () => {
    const row = hit("doc-1", "中文\n\u001btitle", "a\tfile.md", "line\n2\u009b\u2028");
    hub.replies.push(hits([{ ...row, extra: TOKEN }], true));
    const result = await run(["search", "--json", "登入", "流程"]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.trimEnd()).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
    expect(JSON.parse(result.stdout)).toEqual({ kind: "documents", hits: [row], hasMore: true });
    expect(hub.received[0].url.searchParams.get("q")).toBe("登入 流程");
    expect(hub.received[0].url.searchParams.has("json")).toBe(false);
  });

  it("returns an empty hits array for --tasks with no matches and preserves the profile", async () => {
    await configure(["--profile", "team"]);
    const answer = { kind: "tasks", hits: [], hasMore: false };
    hub.replies.push({ status: 200, body: answer });
    const result = await run(["search", "--tasks", "auth", "--profile", "team", "--json"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(`${JSON.stringify(answer)}\n`);
    expect(hub.received[0].url.searchParams.get("kind")).toBe("tasks");
  });

  it("read --json supports one document, an ordered batch and one task result", async () => {
    const markdown = "a\n\tb\u001b[31m";
    const second = "0192f0a4-1b2c-7d3e-8f40-0000000000b2";
    const task = { taskResultId: B1, revisionNo: 1, content: { title: "result" }, references: [] };
    const cases: [string[], Record<string, unknown>][] = [
      [[B1], { documentId: B1, markdown }],
      [["--batch", B1, "b.md"], { documentIds: [B1, second], markdown }],
      [["--task", B1], task],
    ];
    for (const [args, answer] of cases) {
      hub.replies.push({ status: 200, body: { ...answer, extra: TOKEN } });
      const result = await run(["read", "--json", ...args]);
      expect(result.code).toBe(0);
      expect(result.out).toBe(`${JSON.stringify(answer)}\n`);
    }
  });

  it("keeps stdout empty on failure, including untrusted, mismatched and incomplete answers", async () => {
    for (const [args, body] of [
      [["search", "missing"], { hits: [], hasMore: false }],
      [["search", "--tasks", "wrong"], { kind: "documents", hits: [], hasMore: false }],
      [["search", "invalid"], { kind: "documents", hits: [{ id: "fake" }], hasMore: false }],
      [["read", B1], { markdown: "PRIVATE" }],
      [["read", B1], { documentId: "other", markdown: "PRIVATE" }],
    ] as const) {
      hub.replies.push({ status: 200, body });
      const result = await run([...args, "--json"]);
      expect(result.code).toBe(3);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain("PRIVATE");
    }
    hub.replies.push(error(401, "CREDENTIAL_INVALID"));
    const result = await run(["search", "fail", "--json"]);
    expect(result.code).toBe(4);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("configure --rotate");
  });

  it("supports local status and empty document lists and feedback with no prose or secrets", async () => {
    const status = await run(["status", "--json"]);
    expect(status.code).toBe(0);
    expect(JSON.parse(status.out)).toEqual({ configured: true, bindingId: B1, hubUrl: hub.url });
    expect(hub.received).toHaveLength(0);
    const documents = { documents: [], hasMore: false };
    const feedback = { documentId: B1, revisionId: "rev", threads: [] };
    hub.replies.push({ status: 200, body: { ...documents, extra: TOKEN } }, { status: 200, body: { ...feedback, extra: TOKEN } });
    expect(JSON.parse((await run(["doc", "list", "--json"])).out)).toEqual(documents);
    expect(JSON.parse((await run(["feedback", "--all", B1, "--json"])).out)).toEqual(feedback);
  });

  it("returns typed nonempty document summaries and refuses malformed entries", async () => {
    const document = { documentId: B1, title: "Guide", revisionId: "rev", revisionNo: 2, updatedAt: "2026-10-14T15:00:00.000Z" };
    hub.replies.push({ status: 200, body: { documents: [{ ...document, extra: TOKEN }], hasMore: true } });
    const result = await run(["doc", "list", "--json"]);
    expect(JSON.parse(result.out)).toEqual({ documents: [document], hasMore: true });
    hub.replies.push({ status: 200, body: { documents: [null], hasMore: false } });
    const malformed = await run(["doc", "list", "--json"]);
    expect(malformed.code).toBe(3);
    expect(malformed.stdout).toBe("");
  });

  it.each([["search", "API"], ["read", "doc.md"], ["feedback", B1], ["status"]])(
    "%s rejects a misspelled profile before using the default binding", async (command, ref) => {
      const result = await run([command, ...(ref ? [ref] : []), "--json", "--profiel", "work"]);
      expect(result.code).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("--profiel");
      expect(hub.received).toHaveLength(0);
    },
  );

  it("refuses --json on writes before they run and treats arguments after -- as text", async () => {
    for (const args of [["install-agent", "--json", "ignored"], ["doc", "new", "--json"], ["export", "--json", "ignored"]]) {
      expect((await run(args)).code).toBe(2);
    }
    expect(hub.received).toHaveLength(0);
    hub.replies.push(hits([]));
    expect((await run(["search", "--", "--json"])).out).toBe("No results.\n");
    expect(hub.received[0].url.searchParams.get("q")).toBe("--json");
  });
});

describe("profiles", () => {
  it("--profile-b64 selects that profile's binding for search and read", async () => {
    const second = "0192f0a4-1b2c-7d3e-8f40-0000000000b2";
    const secondToken = "khx_TEST-second-token-value-0002";
    await configure();
    expect((await run(["configure", "--profile", "team", "--hub-url", hub.url, "--binding-id", second, "--allow-insecure-localhost"], { stdin: secondToken })).code).toBe(0);
    const encoded = Buffer.from("team", "utf8").toString("base64url");

    hub.replies.push(hits([hit("doc-1", "Auth", null, "One.")]));
    const search = await run(["search", "auth", "--profile-b64", encoded]);
    expect(search.code).toBe(0);
    expect(hub.received[0].token).toBe(secondToken);

    hub.replies.push({ status: 200, body: { documentId: "doc-1", markdown: "Body.\n" } });
    const read = await run(["read", "doc-1", "--profile-b64", encoded]);
    expect(read.code).toBe(0);
    expect(hub.received[1].token).toBe(secondToken);

    expect(search.out).not.toContain(secondToken);
    expect(read.out).not.toContain(secondToken);
  });
});

describe("untrusted or failed answers", () => {
  beforeEach(async () => { await configure(); });

  it("exits 3 and prints nothing from the body when a 200 is HTML", async () => {
    hub.replies.push({ status: 200, raw: "<html>sign in</html>" });
    const document = await run(["read", "auth.md"]);
    expect(document.code).toBe(3);
    expect(document.out).not.toContain("sign in");
    expect(document.out).not.toContain("<html>");

    hub.replies.push({ status: 200, raw: "<html>sign in</html>" });
    const search = await run(["search", "auth"]);
    expect(search.code).toBe(3);
    expect(search.out).not.toContain("sign in");
  });

  it("exits 3 on a redirect and does not follow it", async () => {
    const elsewhere: string[] = [];
    const other = createServer((request, response) => {
      elsewhere.push(String(request.headers["x-knowledge-hub-export-token"]));
      response.end("stolen");
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const port = (other.address() as { port: number }).port;
    try {
      hub.replies.push({ status: 302, location: `http://127.0.0.1:${port}/steal` });
      const result = await run(["read", "auth.md"]);
      expect(result.code).toBe(3);
      expect(result.out).toMatch(/redirect/i);
      expect(elsewhere).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });

  it("exits 3 on a timeout", async () => {
    hub.replies.push("timeout");
    const result = await run(["search", "auth"]);
    expect(result.code).toBe(3);
    expect(result.out).toMatch(/No answer/i);
  });

  it.each([[401, 4], [403, 4], [413, 4], [422, 2], [503, 3]])("maps %i to exit %i", async (status, expected) => {
    hub.replies.push(error(status, "X"));
    expect((await run(["search", "auth"])).code).toBe(expected);
  });

  it("prints a 503's server code and message and exits 3", async () => {
    hub.replies.push({ status: 503, body: { error: { code: "TASK_SEARCH_UNAVAILABLE", message: "Task search is not enabled on this Hub." } } });
    const result = await run(["search", "--tasks", "auth"]);
    expect(result.code).toBe(3);
    expect(result.out).toContain("TASK_SEARCH_UNAVAILABLE");
    expect(result.out).toContain("Task search is not enabled on this Hub.");
  });

  it("prints the generic line for a 503 without the routes' error shape", async () => {
    hub.replies.push({ status: 503, body: { unexpected: true } });
    const result = await run(["search", "auth"]);
    expect(result.code).toBe(3);
    expect(result.out).toBe("Knowledge Hub answered 503.\n");
  });

  it("exits 3 and prints nothing from a 200 whose JSON has the wrong shape", async () => {
    hub.replies.push({ status: 200, body: { kind: "documents", hits: "MARKER-not-an-array", hasMore: false } });
    const search = await run(["search", "auth"]);
    expect(search.code).toBe(3);
    expect(search.out).toBe("The answer (200) did not come from Knowledge Hub's read API.\n");
    expect(search.out).not.toContain("MARKER");

    hub.replies.push({ status: 200, body: {} });
    const document = await run(["read", "auth.md"]);
    expect(document.code).toBe(3);
    expect(document.out).toBe("The answer (200) did not come from Knowledge Hub's read API.\n");

    hub.replies.push({ status: 200, body: { taskResultId: "tr-1", revisionNo: 1, content: { title: "MARKER" } } });
    const task = await run(["read", "tr-1", "--task"]);
    expect(task.code).toBe(3);
    expect(task.out).toBe("The answer (200) did not come from Knowledge Hub's read API.\n");
    expect(task.out).not.toContain("MARKER");
  });

  it("401 and 403 name configure --rotate", async () => {
    for (const status of [401, 403]) {
      hub.replies.push(error(status, "X"));
      const result = await run(["search", "auth"]);
      expect(result.code).toBe(4);
      expect(result.out).toContain(`knowledge-hub configure --rotate ${B1}`);
    }
  });

  it("never prints the token, on any path above", async () => {
    for (const reply of [
      hits([hit("doc-1", "Auth", null, "One.")]),
      error(401, "CREDENTIAL_INVALID"),
      error(409, "AMBIGUOUS", { candidateDocumentIds: ["doc-a"] }),
      error(404, "NOT_FOUND"),
      { status: 200, raw: "<html>sign in</html>" },
      error(503, "X"),
    ]) {
      hub.replies.push(reply);
      await run(["search", "auth"]);
    }
    hub.replies.push("timeout");
    await run(["read", "auth.md"]);
    // afterEach asserts every recorded output lacks the token.
    expect(outputs.every((output) => !output.includes(TOKEN))).toBe(true);
  });
});

describe("status", () => {
  it("status exits 0 when configured and contacts nothing", async () => {
    await configure();
    const result = await run(["status"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(`Configured: binding ${B1} at ${hub.url}.\n`);
    expect(hub.received).toHaveLength(0);
  });

  it("status exits 2 with the configure hint when not configured or the credential is missing", async () => {
    const missing = await run(["status"]);
    expect(missing.code).toBe(2);
    expect(missing.out).toContain("knowledge-hub configure");

    await configure();
    rmSync(path.join(home, ".config", "knowledge-hub", "credentials", `${B1}.json`));
    const noCredential = await run(["status"]);
    expect(noCredential.code).toBe(2);
    expect(noCredential.out).toContain(`knowledge-hub configure --rotate ${B1}`);
    expect(hub.received).toHaveLength(0);
  });

  it("status names the profile when it is not configured", async () => {
    const result = await run(["status", "--profile", "team"]);
    expect(result.code).toBe(2);
    expect(result.out).toContain("for profile team");
  });

  it("status honours --profile-b64 and exits 2 for a malformed value", async () => {
    const second = "0192f0a4-1b2c-7d3e-8f40-0000000000b2";
    const secondToken = "khx_TEST-second-token-value-0002";
    await configure();
    expect((await run(["configure", "--profile", "team", "--hub-url", hub.url, "--binding-id", second, "--allow-insecure-localhost"], { stdin: secondToken })).code).toBe(0);
    const encoded = Buffer.from("team", "utf8").toString("base64url");

    const result = await run(["status", "--profile-b64", encoded]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(`Configured: binding ${second} at ${hub.url}.\n`);

    const malformed = await run(["status", "--profile-b64", "%%%"]);
    expect(malformed.code).toBe(2);
    expect(malformed.out).toContain("Invalid --profile-b64 value.");
    expect(hub.received).toHaveLength(0);
  });
});

describe("usage", () => {
  it("search with no words and read with zero or two refs are usage errors (exit 2)", async () => {
    expect((await run(["search"])).code).toBe(2);
    expect((await run(["read"])).code).toBe(2);
    expect((await run(["read", "one", "two"])).code).toBe(2);
    expect(hub.received).toHaveLength(0);
  });
});
