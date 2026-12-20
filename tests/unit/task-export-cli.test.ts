import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseTaskArtifact, parseTaskContent } from "@/modules/task-knowledge/domain/task-artifact";

const CLI = path.join(process.cwd(), "tools/linkwell/bin/linkwell.mjs");
const FIXTURES = path.join(process.cwd(), "tests/fixtures/task-artifact");
const B1 = "0192f0a4-1b2c-7d3e-8f40-0000000000b1";
const B2 = "0192f0a4-1b2c-7d3e-8f40-0000000000b2";
const TOKEN = "khx_TEST-token-value-that-must-never-leak-0001";
const TOKEN2 = "khx_TEST-token-value-that-must-never-leak-0002";

const fixture = (file: string) => readFileSync(path.join(FIXTURES, file), "utf8");
const minimal = JSON.parse(fixture("content/valid-minimal.json"));
const content = (overrides: Record<string, unknown> = {}) => JSON.stringify({ ...minimal, ...overrides });

type Reply = { status: number; body?: unknown; raw?: string; location?: string } | "timeout";
type Received = { token: string | undefined; body: Buffer; json: Record<string, unknown> };

/** A stand-in Linkwell: answers from a queue, else accepts as the configured binding would. */
class FakeHub {
  private server!: Server;
  private sockets = new Set<Socket>();
  replies: Reply[] = [];
  received: Received[] = [];
  tokenHeader = "x-linkwell-export-token";
  bindingId = B1;
  url = "";

  async start() {
    this.server = createServer((request, response) => void this.handle(request, response));
    this.server.on("connection", (socket) => { this.sockets.add(socket); socket.on("close", () => this.sockets.delete(socket)); });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const address = this.server.address();
    this.url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  }

  async stop() {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const json = JSON.parse(body.toString("utf8"));
    this.received.push({ token: request.headers[this.tokenHeader] as string | undefined, body, json });
    const reply = this.replies.shift() ?? { status: 201, body: { taskResultId: `tr-${json.taskId}`, revisionNo: json.artifactRevision, bindingId: this.bindingId, url: "/w/w1/tasks/tr" } };
    if (reply === "timeout") return;
    response.writeHead(reply.status, { "content-type": reply.raw === undefined ? "application/json" : "text/html", ...(reply.location ? { location: reply.location } : {}) });
    response.end(reply.raw ?? JSON.stringify(reply.body ?? {}));
  }
}

const ok = (status: number, bindingId = B1, revisionNo = 1) => ({ status, body: { taskResultId: "tr", revisionNo, bindingId, url: "/w/w1/tasks/tr" } });
const error = (status: number, code: string, extra: Record<string, unknown> = {}) => ({ status, body: { error: { code, message: `${code} message`, ...extra } } });

let hub: FakeHub;
let home: string;
let project: string;
let outputs: string[];

function run(args: string[], options: { stdin?: string; stdinChunks?: Buffer[]; cwd?: string; viaShell?: boolean } = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const spawnOptions = {
      cwd: options.cwd ?? project,
      env: { NODE_ENV: "test" as const, HOME: home, USERPROFILE: home, PATH: process.env.PATH ?? "", LINKWELL_TIMEOUT_MS: "1500" },
    };
    // Execute generated hints through the platform's real shell, not only
    // through Node's argv-based spawn (which would hide shell-quoting bugs).
    const quoteExecutable = (value: string) => process.platform === "win32"
      ? `"${value.replaceAll('"', '""')}"`
      : `'${value.replaceAll("'", "'\\''")}'`;
    const child: ChildProcessWithoutNullStreams = options.viaShell
      ? spawn(`${quoteExecutable(process.execPath)} ${quoteExecutable(CLI)} ${args.join(" ")}`, { ...spawnOptions, shell: true })
      : spawn(process.execPath, [CLI, ...args], spawnOptions);
    let out = "";
    child.stdout.on("data", (data) => { out += data; });
    child.stderr.on("data", (data) => { out += data; });
    if (options.stdinChunks) {
      // Separate writes so a multibyte UTF-8 character can reach stdin in two chunks.
      void (async () => {
        for (const chunk of options.stdinChunks ?? []) {
          child.stdin.write(chunk);
          await new Promise((resume) => setTimeout(resume, 40));
        }
        child.stdin.end();
      })();
    } else {
      child.stdin.end(options.stdin ?? "");
    }
    child.on("close", (code) => {
      outputs.push(out);
      // A --token line carries the token by design (spec Amendment 4); what it prints must still never echo it.
      if (!args.includes("--token") && !args.some((arg) => arg.startsWith("--token="))) outputs.push(args.join(" "));
      resolve({ code: code ?? -1, out });
    });
  });
}

const configure = (extra: string[] = [], stdin = TOKEN, cwd?: string) =>
  run(["configure", "--hub-url", hub.url, "--binding-id", B1, "--allow-insecure-localhost", ...extra], { stdin, cwd });
const exportNew = (stdin = content()) => run(["export", "--new"], { stdin });
const taskIdOf = (out: string) => /Task ID: ([0-9a-f-]{36})/.exec(out)?.[1] ?? /--retry ([0-9a-f-]{36})/.exec(out)?.[1] ?? "";

function filesUnder(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = path.join(root, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}
const savedRevisions = () => filesUnder(home).filter((file) => /rev-\d+\.json$/.test(file));

beforeEach(async () => {
  hub = new FakeHub();
  await hub.start();
  home = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-home-")));
  project = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-project-")));
  outputs = [];
});

afterEach(async () => {
  await hub.stop();
  // The token never leaves the credential file: not in output, arguments, saved revisions or the project.
  for (const output of outputs) expect(output).not.toContain(TOKEN);
  for (const file of [...filesUnder(home).filter((f) => !f.includes(`${path.sep}credentials${path.sep}`)), ...filesUnder(project)]) {
    expect(readFileSync(file, "utf8")).not.toContain(TOKEN);
  }
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

describe("configure", () => {
  it("stores the credential once per binding, outside the project, private to the user", async () => {
    expect((await configure()).code).toBe(0);
    const credentials = filesUnder(home).filter((file) => file.includes(`${path.sep}credentials${path.sep}`));
    expect(credentials).toHaveLength(1);
    expect(readFileSync(credentials[0], "utf8")).toContain(TOKEN);
    if (process.platform !== "win32") expect(statSync(credentials[0]).mode & 0o777).toBe(0o600);
    expect(filesUnder(project)).toEqual([]);
  });

  const credentialFiles = () => filesUnder(home).filter((file) => file.includes(`${path.sep}credentials${path.sep}`));

  it("exports to a pre-Linkwell server without replaying the write", async () => {
    await configure(["--profile", "legacy"]);
    hub.tokenHeader = "x-knowledge-hub-export-token";
    expect((await run(["export", "--new", "--profile", "legacy"], { stdin: content() })).code).toBe(0);
    expect(hub.received.map(request => request.token)).toEqual([TOKEN]);
  });

  it("takes the token from --token, so the setup line configures in one paste", async () => {
    const result = await run(["configure", "--hub-url", hub.url, "--binding-id", B1, "--token", TOKEN, "--allow-insecure-localhost"]);
    expect(result.code).toBe(0);
    expect(credentialFiles()).toHaveLength(1);
    expect(readFileSync(credentialFiles()[0], "utf8")).toContain(TOKEN);
    if (process.platform !== "win32") expect(statSync(credentialFiles()[0]).mode & 0o777).toBe(0o600);
    expect((await exportNew()).code).toBe(0);
    expect(hub.received[0].token).toBe(TOKEN);
  });

  it("takes the new token from --token on --rotate", async () => {
    expect((await configure()).code).toBe(0);
    const result = await run(["configure", "--rotate", B1, "--token", TOKEN2]);
    expect(result.code).toBe(0);
    expect(readFileSync(credentialFiles()[0], "utf8")).toContain(TOKEN2);
    expect((await exportNew()).code).toBe(0);
    expect(hub.received[0].token).toBe(TOKEN2);
  });

  it("refuses an empty --token and stores nothing", async () => {
    const result = await run(["configure", "--hub-url", hub.url, "--binding-id", B1, "--token", "", "--allow-insecure-localhost"]);
    expect(result.code).toBe(2);
    expect(credentialFiles()).toEqual([]);
  });

  it("refuses the masked token the Agents page shows, from --token, --rotate, a prompt or stdin, and stores nothing", async () => {
    const masked = "khx_\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022abcd";
    const base = ["configure", "--hub-url", hub.url, "--binding-id", B1, "--allow-insecure-localhost"];
    for (const result of [
      await run([...base, "--token", masked]),
      await run(base, { stdin: masked }),
      await run(["configure", "--rotate", B1, "--token", masked]),
      await run([...base, "--token", "khx_has space"]),
    ]) {
      expect(result.code).toBe(2);
      expect(result.out).toContain("masked token");
      expect(result.out).toContain("Copy setup line");
      expect(result.out).toContain("Show token");
    }
    expect(credentialFiles()).toEqual([]);
  });

  it("does not echo a token it refuses to use, whether the Hub URL or the flag spelling is wrong", async () => {
    const url = await run(["configure", "--hub-url", "http://hub.example.com", "--binding-id", B1, "--token", TOKEN]);
    expect(url.code).toBe(2);
    const spelling = await run(["configure", "--hub-url", hub.url, "--binding-id", B1, `--token=${TOKEN}`]);
    expect(spelling.code).toBe(2);
    expect(spelling.out).toContain("--name value");
    expect(credentialFiles()).toEqual([]);
  });

  it("refuses http:// without the flag, and any non-localhost http:// with it", async () => {
    expect((await run(["configure", "--hub-url", hub.url, "--binding-id", B1], { stdin: TOKEN })).code).toBe(2);
    expect((await run(["configure", "--hub-url", "http://hub.example.com", "--binding-id", B1, "--allow-insecure-localhost"], { stdin: TOKEN })).code).toBe(2);
    expect((await run(["configure", "--hub-url", "http://localhost:3000", "--binding-id", B1, "--allow-insecure-localhost"], { stdin: TOKEN })).code).toBe(0);
    expect((await run(["configure", "--hub-url", "https://hub.example.com", "--binding-id", B1], { stdin: TOKEN })).code).toBe(0);
  });

  it("one configure serves every project and worktree of the user", async () => {
    const git = (args: string[], cwd = project) => spawnSync("git", args, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
    git(["init", "-q"]);
    git(["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "x"]);
    const sibling = path.join(project, "..", `${path.basename(project)}-wt`);
    git(["worktree", "add", "-q", sibling]);
    const unrelated = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-other-")));
    try {
      expect((await configure([], TOKEN, unrelated)).code).toBe(0);
      const nested = path.join(project, "sub");
      mkdirSync(nested);
      for (const cwd of [nested, sibling, unrelated]) expect((await run(["export", "--new"], { stdin: content(), cwd })).code).toBe(0);
      expect(hub.received.map((request) => request.token)).toEqual([TOKEN, TOKEN, TOKEN]);
    } finally {
      rmSync(sibling, { recursive: true, force: true });
      rmSync(unrelated, { recursive: true, force: true });
    }
  });

  it("keeps an unconfirmed legacy revision after restoring only state and reconfiguring", async () => {
    const legacy = path.join(home, process.platform === "win32" ? "AppData/Roaming" : ".config", "knowledge-hub");
    mkdirSync(legacy, { recursive: true });
    expect((await configure()).code).toBe(0);
    hub.replies.push(error(503, "UNAVAILABLE"));
    const pending = await exportNew();
    expect(pending.code).toBe(3);
    rmSync(legacy, { recursive: true });
    expect((await configure()).code).toBe(0);

    const blocked = await exportNew();
    expect(blocked.code).toBe(2);
    expect(blocked.out).toContain(`--retry ${taskIdOf(pending.out)}`);
    expect(hub.received).toHaveLength(1);
    expect((await run(["export", "--retry", taskIdOf(pending.out)])).code).toBe(0);
    expect(hub.received[1].body.equals(hub.received[0].body)).toBe(true);
  });

  it("an unconfirmed export from one project blocks --new from another, listing its --retry", async () => {
    const other = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-other-")));
    try {
      await configure();
      hub.replies.push("timeout");
      const pending = await exportNew();
      expect(pending.code).toBe(3);
      const blocked = await run(["export", "--new"], { stdin: content({ title: "Different work" }), cwd: other });
      expect(blocked.code).toBe(2);
      expect(blocked.out).toContain(`linkwell export --retry ${taskIdOf(pending.out)}`);
      expect(hub.received).toHaveLength(1);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("refuses an export before configure, naming configure", async () => {
    const result = await exportNew();
    expect(result.code).toBe(2);
    expect(result.out).toContain("linkwell configure");
    expect(result.out).not.toContain("--from");
    expect(hub.received).toHaveLength(0);
  });

  it("separates bindings by --profile", async () => {
    await configure();
    await run(["configure", "--profile", "team", "--hub-url", hub.url, "--binding-id", B2, "--allow-insecure-localhost"], { stdin: TOKEN2 });
    hub.bindingId = B2;
    expect((await run(["export", "--new", "--profile", "team"], { stdin: content() })).code).toBe(0);
    expect(hub.received[0].token).toBe(TOKEN2);
  });

  it("--rotate updates every project using the binding", async () => {
    await configure();
    const other = realpathSync(mkdtempSync(path.join(tmpdir(), "kh-other-")));
    try {
      expect((await run(["configure", "--rotate", B1], { stdin: TOKEN2 })).code).toBe(0);
      await exportNew();
      await run(["export", "--new"], { stdin: content(), cwd: other });
      expect(hub.received.map((request) => request.token)).toEqual([TOKEN2, TOKEN2]);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});


describe("non-default profile recovery commands", () => {
  const profile = "team";
  const profileFlag = ["--profile", profile];
  const suffix = "--profile team";
  beforeEach(async () => {
    expect((await run(["configure", "--hub-url", hub.url, "--binding-id", B2, "--allow-insecure-localhost", ...profileFlag], { stdin: TOKEN2 })).code).toBe(0);
    hub.bindingId = B2;
  });

  it("keeps --profile in pending, retry and update commands, all of which remain usable", async () => {
    hub.replies.push("timeout");
    const first = await run(["export", "--new", ...profileFlag], { stdin: content({ title: "First" }) });
    expect(first.code).toBe(3);
    const taskId = taskIdOf(first.out);
    expect(first.out).toContain(`linkwell export --retry ${taskId} ${suffix}`);

    const blocked = await run(["export", "--new", ...profileFlag], { stdin: content({ title: "Second" }) });
    expect(blocked.code).toBe(2);
    expect(blocked.out).toContain(`linkwell export --retry ${taskId} ${suffix}`);

    const printedRetry = first.out.match(/linkwell export --retry [^\r\n]+/)?.[0] ?? "";
    expect(printedRetry).toContain(suffix);
    const retried = await run(printedRetry.split(" ").slice(1), { viaShell: true });
    expect(retried.code).toBe(0);
    expect(retried.out).toContain(`linkwell export --task ${taskId} ${suffix}`);

    hub.replies.push(error(503, "WORKSPACE_BUSY"));
    const update = await run(["export", "--task", taskId, ...profileFlag], { stdin: content({ summary: "Next revision" }) });
    expect(update.code).toBe(3);
    expect(update.out).toContain(`linkwell export --retry ${taskId} ${suffix}`);

    const blockedUpdate = await run(["export", "--task", taskId, ...profileFlag], { stdin: content({ summary: "Another revision" }) });
    expect(blockedUpdate.code).toBe(2);
    expect(blockedUpdate.out).toContain(`linkwell export --retry ${taskId} ${suffix}`);

    const retriedUpdate = await run(["export", "--retry", taskId, ...profileFlag]);
    expect(retriedUpdate.code).toBe(0);
    expect(retriedUpdate.out).toContain(`linkwell export --task ${taskId} ${suffix}`);
  });

  it("retains the profile on credential errors, discard hints and revision conflicts", async () => {
    hub.replies.push(error(401, "CREDENTIAL_INVALID"));
    const first = await run(["export", "--new", ...profileFlag], { stdin: content() });
    expect(first.code).toBe(4);
    const taskId = taskIdOf(first.out);
    expect(first.out).toContain(`linkwell export --retry ${taskId} ${suffix}`);
    expect(first.out).toContain(`linkwell export --discard ${taskId} ${suffix}`);

    expect((await run(["export", "--discard", taskId, ...profileFlag])).code).toBe(0);
    const accepted = await run(["export", "--new", ...profileFlag], { stdin: content() });
    expect(accepted.code).toBe(0);
    const confirmedId = taskIdOf(accepted.out);
    hub.replies.push(error(409, "REVISION_OUT_OF_ORDER", { latestRevisionNo: 2 }));
    const conflict = await run(["export", "--task", confirmedId, ...profileFlag], { stdin: content({ summary: "Update" }) });
    expect(conflict.code).toBe(4);
    expect(conflict.out).toContain(`linkwell export --task ${confirmedId} ${suffix}`);
  });

  it.each(["dev\'s; echo injected", "中 文 $()"])("prints a portable encoded profile and accepts it when pasted back (%s)", async (trickyProfile) => {
    expect((await run(["configure", "--hub-url", hub.url, "--binding-id", B2, "--allow-insecure-localhost", "--profile", trickyProfile], { stdin: TOKEN2 })).code).toBe(0);
    const result = await run(["export", "--new", "--profile", trickyProfile], { stdin: content() });
    expect(result.code).toBe(0);
    const taskId = taskIdOf(result.out);
    const encoded = Buffer.from(trickyProfile, "utf8").toString("base64url");
    const hint = `linkwell export --task ${taskId} --profile-b64 ${encoded}`;
    expect(result.out).toContain(hint);
    // A copied hint contains only shell-safe tokens, without quoting or expansions.
    expect(hint).toMatch(/^linkwell export --task [a-f0-9-]+ --profile-b64 [A-Za-z0-9_-]+$/);
    const recovered = await run(hint.split(" ").slice(1), { stdin: content({ summary: "Updated via printed hint" }), viaShell: true });
    expect(recovered.code).toBe(0);
    expect(hub.received.at(-1)?.json.artifactRevision).toBe(2);
    expect(hub.received.at(-1)?.token).toBe(TOKEN2);
  });

  it("refuses invalid or ambiguous encoded profile flags", async () => {
    for (const extra of [
      ["--profile-b64", "??"],
      ["--profile-b64", "a"],
      ["--profile", "team", "--profile-b64", Buffer.from("team").toString("base64url")],
    ]) {
      const result = await run(["export", "--new", ...extra], { stdin: content() });
      expect(result.code).toBe(2);
      expect(result.out).toMatch(/profile-b64/);
      expect(hub.received).toHaveLength(0);
    }
  });
});

describe("UTF-8 stdin decoding", () => {
  beforeEach(async () => { await configure(); });

  it("preserves Chinese characters when a pipe splits inside a multibyte sequence", async () => {
    const original = content({ title: "中文任務", summary: "修正跨區塊的中文輸入，不能替換成亂碼。" });
    const bytes = Buffer.from(original, "utf8");
    const split = bytes.indexOf(Buffer.from("中", "utf8")) + 1;
    expect(split).toBeGreaterThan(0);
    const result = await run(["export", "--new"], { stdinChunks: [bytes.subarray(0, split), bytes.subarray(split)] });
    expect(result.code).toBe(0);
    expect(hub.received).toHaveLength(1);
    expect(hub.received[0].json.title).toBe("中文任務");
    expect(hub.received[0].json.summary).toBe("修正跨區塊的中文輸入，不能替換成亂碼。");
    expect(hub.received[0].json).toMatchObject({ title: "中文任務", summary: "修正跨區塊的中文輸入，不能替換成亂碼。" });
  });
});

describe("completedAt", () => {
  beforeEach(async () => { await configure(); });
  const withoutTime = () => { const { completedAt: _omit, ...rest } = minimal; void _omit; return JSON.stringify(rest); };

  it("is set by the CLI to the current time when the Agent leaves it out", async () => {
    const before = Date.now();
    expect((await exportNew(withoutTime())).code).toBe(0);
    const sent = hub.received[0].json.completedAt as string;
    expect(sent).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/);
    expect(Date.parse(sent)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(sent)).toBeLessThanOrEqual(Date.now() + 1000);
    expect(() => parseTaskArtifact(hub.received[0].json)).not.toThrow();
  });

  it("keeps the Agent's own time when it gives one", async () => {
    await exportNew(content({ completedAt: "2026-11-04T10:00:00+08:00" }));
    expect(hub.received[0].json.completedAt).toBe("2026-11-04T10:00:00+08:00");
  });

  it("a retry resends the same bytes, the CLI-set time included", async () => {
    hub.replies.push("timeout");
    const first = await exportNew(withoutTime());
    expect(first.code).toBe(3);
    expect((await run(["export", "--retry", taskIdOf(first.out)])).code).toBe(0);
    expect(hub.received[1].body.equals(hub.received[0].body)).toBe(true);
  });

  it("still refuses a malformed time", async () => {
    expect((await exportNew(content({ completedAt: "yesterday" }))).code).toBe(2);
    expect(hub.received).toHaveLength(0);
  });
});

describe("configure after a rotation", () => {
  it("replaces the stored credential when configure is run again with a new token", async () => {
    await configure();
    expect((await configure([], TOKEN2)).code).toBe(0);
    await exportNew();
    expect(hub.received[0].token).toBe(TOKEN2);
  });
});

describe("untrusted answers", () => {
  it("never follows a redirect, so the token reaches no other host", async () => {
    await configure();
    const elsewhere: string[] = [];
    const other = createServer((request, response) => { elsewhere.push(String(request.headers["x-linkwell-export-token"])); response.end(); });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const port = (other.address() as { port: number }).port;
    try {
      for (const status of [302, 307]) hub.replies.push({ status, location: `http://127.0.0.1:${port}/steal` });
      const first = await run(["export", "--new"], { stdin: content() });
      expect(first.code).toBe(4);
      expect(first.out).toMatch(/redirect/i);
      const id = taskIdOf(first.out);
      expect((await run(["export", "--retry", id])).code).toBe(4);
      expect(elsewhere).toEqual([]);
      expect((await run(["export", "--retry", id])).code).toBe(0);
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });

  it.each([404, 401])("keeps the revision for --retry when a %s is not Linkwell's answer", async (status) => {
    await configure();
    hub.replies.push({ status, raw: "<html>Not here</html>" });
    const first = await run(["export", "--new"], { stdin: content() });
    expect(first.code).toBe(4);
    expect(first.out).toMatch(/not Linkwell's answer/i);
    expect(first.out).not.toContain("configure --rotate");
    expect((await run(["export", "--retry", taskIdOf(first.out)])).code).toBe(0);
  });

  it("treats a 2xx that is not Linkwell's answer as unknown, not as stored or mismatched", async () => {
    await configure();
    hub.replies.push({ status: 200, raw: "<html>sign in</html>" });
    const first = await run(["export", "--new"], { stdin: content() });
    expect(first.code).toBe(3);
    expect(first.out).toMatch(/may already be stored/i);
    expect(first.out).not.toMatch(/undefined/);
    expect((await run(["export", "--retry", taskIdOf(first.out)])).code).toBe(0);
  });
});

describe("export --new", () => {
  beforeEach(async () => { await configure(); });

  it("mints a UUIDv4 task, saves revision 1, and posts exactly the saved bytes", async () => {
    const result = await exportNew();
    expect(result.code).toBe(0);
    const [request] = hub.received;
    expect(request.token).toBe(TOKEN);
    expect(request.json).toMatchObject({ schemaVersion: 1, artifactRevision: 1, title: minimal.title });
    expect(request.json.taskId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const [saved] = savedRevisions();
    expect(readFileSync(saved).equals(request.body)).toBe(true);
    expect(result.out).toContain(`${hub.url}/w/w1/tasks/tr`);
    expect(result.out).toContain(`Task ID: ${request.json.taskId}`);
    expect(result.out).toContain(`linkwell export --task ${request.json.taskId}`);
  });

  it.each(["taskId", "artifactRevision", "schemaVersion", "bindingId"])("refuses content carrying %s and sends nothing", async (field) => {
    expect((await exportNew(content({ [field]: 1 }))).code).toBe(2);
    expect(hub.received).toHaveLength(0);
  });

  it("refuses unsafe CODE_FILE paths but accepts a deleted file's relative path", async () => {
    for (const bad of ["../x.ts", "/abs/x.ts", "C:\\x.ts"]) {
      expect((await exportNew(content({ references: [{ type: "CODE_FILE", path: bad }] }))).code).toBe(2);
    }
    expect((await exportNew(content({ references: [{ type: "CODE_FILE", path: "src/removed-in-this-task.ts" }] }))).code).toBe(0);
  });

  it.each([
    ["the configured token", TOKEN, "configured-export-token"],
    ["a PEM private key", "-----BEGIN RSA PRIVATE KEY-----", "pem-private-key"],
    ["an AWS access key id", "AKIAABCDEFGHIJKLMNOP", "aws-access-key-id"],
    ["a GitHub token", `ghp_${"a".repeat(36)}`, "github-token"],
    ["a GitHub fine-grained token", `github_pat_${"A".repeat(30)}`, "github-token"],
  ])("refuses content containing %s, naming only the rule", async (_name, secret, rule) => {
    const result = await exportNew(content({ summary: `see ${secret} here` }));
    expect(result.code).toBe(2);
    expect(result.out).toContain(rule);
    expect(result.out).not.toContain(secret);
    expect(hub.received).toHaveLength(0);
  });

  it("refuses content that fits 64 KiB alone but not with the CLI fields", async () => {
    const target = 65536 - 20;
    const findings: string[] = [];
    while (Buffer.byteLength(content({ findings: [...findings, "x".repeat(3999)] })) < target) findings.push("x".repeat(3999));
    findings.push("x".repeat(target - Buffer.byteLength(content({ findings: [...findings, ""] }))));
    expect(Buffer.byteLength(content({ findings }))).toBe(target);
    const result = await exportNew(content({ findings }));
    expect(result.code).toBe(2);
    expect(hub.received).toHaveLength(0);
    expect(savedRevisions()).toHaveLength(0);
  });
});

describe("conformance with the server contract", () => {
  const cases = (dir: string) => readdirSync(path.join(FIXTURES, dir)).filter((f) => f.endsWith(".json")).map((f) => `${dir}/${f}`);
  const serverAccepts = (parse: (raw: unknown) => unknown, raw: unknown) => { try { parse(raw); return true; } catch { return false; } };

  it("accepts and rejects the shared fixtures exactly as the server parsers do", async () => {
    // @ts-expect-error -- the CLI is plain JavaScript with no type declarations
    const { validateArtifact, validateContent } = await import("../../tools/linkwell/src/artifact.mjs");
    const cliAccepts = (validate: (raw: unknown) => unknown, raw: unknown) => { try { validate(raw); return true; } catch { return false; } };
    for (const file of ["content/valid-minimal.json", "content/valid-full.json", ...cases("content/invalid")]) {
      const raw = JSON.parse(fixture(file));
      expect([file, cliAccepts(validateContent, raw)]).toEqual([file, serverAccepts(parseTaskContent, raw)]);
    }
    for (const file of ["artifact/valid.json", ...cases("artifact/invalid")]) {
      const raw = JSON.parse(fixture(file));
      expect([file, cliAccepts(validateArtifact, raw)]).toEqual([file, serverAccepts(parseTaskArtifact, raw)]);
    }
  });

  it("refuses every invalid content fixture by naming a field, not by crashing", async () => {
    // @ts-expect-error -- the CLI is plain JavaScript with no type declarations
    const { validateContent } = await import("../../tools/linkwell/src/artifact.mjs");
    for (const file of cases("content/invalid")) {
      let name = "accepted";
      try { validateContent(JSON.parse(fixture(file))); } catch (error) { name = (error as Error).name; }
      expect([file, name]).toEqual([file, "ContractError"]);
    }
  });
});

describe("unconfirmed revisions", () => {
  beforeEach(async () => { await configure(); });

  it("does not execute terminal control sequences from a pending task's saved title or summary", async () => {
    hub.replies.push("timeout");
    const first = await exportNew(content({ title: "Title\u001b]0;changed\u0007", summary: "Summary\u001b[2J hidden" }));
    expect(first.code).toBe(3);
    const blocked = await exportNew();
    expect(blocked.code).toBe(2);
    expect(blocked.out).toContain("Title?]0;changed?");
    expect(blocked.out).toContain("Summary?[2J hidden");
    expect(blocked.out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
  });

  it("a committed-but-timed-out --new blocks a second --new until --retry confirms it", async () => {
    hub.replies.push("timeout");
    const first = await exportNew();
    expect(first.code).toBe(3);
    const taskId = taskIdOf(first.out);
    const blocked = await exportNew(content({ title: "Third" }));
    expect(blocked.code).toBe(2);
    expect(blocked.out).toContain(minimal.title);
    expect(blocked.out).toContain(minimal.completedAt);
    expect(blocked.out).toContain(minimal.summary.slice(0, 30));
    expect(blocked.out).toContain(`linkwell export --retry ${taskId}`);
    hub.replies.push(ok(200));
    const retried = await run(["export", "--retry", taskId]);
    expect(retried.code).toBe(0);
    expect(hub.received[1].body.equals(hub.received[0].body)).toBe(true);
    expect((await exportNew(content({ title: "Third" }))).code).toBe(0);
  });

  it("lists every task with an unconfirmed revision", async () => {
    const a = taskIdOf((await exportNew()).out);
    const b = taskIdOf((await exportNew(content({ title: "B" }))).out);
    hub.replies.push("timeout", error(503, "WORKSPACE_BUSY"));
    expect((await run(["export", "--task", a], { stdin: content({ summary: "A two." }) })).code).toBe(3);
    expect((await run(["export", "--task", b], { stdin: content({ title: "B", summary: "B two." }) })).code).toBe(3);
    const listed = await exportNew(content({ title: "C" }));
    expect(listed.code).toBe(2);
    expect(listed.out).toContain(`--retry ${a}`);
    expect(listed.out).toContain(`--retry ${b}`);
  });

  it.each([
    [error(403, "SCOPE_DENIED")],
    [error(413, "PAYLOAD_TOO_LARGE")],
    [error(422, "INVALID_ARTIFACT")],
    [error(409, "REVISION_CONFLICT", { latestRevisionNo: 1 })],
    [error(409, "REVISION_OUT_OF_ORDER", { latestRevisionNo: 0 })],
  ])("a rejected revision (%j) never blocks the next --new", async (reply) => {
    hub.replies.push(reply);
    expect((await exportNew()).code).toBe(4);
    expect((await exportNew(content({ title: "Other" }))).code).toBe(0);
  });

  it.each([[error(401, "CREDENTIAL_INVALID")], [error(409, "TASK_ARCHIVED")]])("%j stays unconfirmed and --retry succeeds later", async (reply) => {
    hub.replies.push(reply);
    const first = await exportNew();
    expect(first.code).toBe(4);
    const taskId = taskIdOf(first.out);
    expect(first.out).toContain(`--discard ${taskId}`);
    expect((await exportNew(content({ title: "Other" }))).code).toBe(2);
    expect((await run(["export", "--retry", taskId])).code).toBe(0);
  });

  it("401 names configure --rotate and --discard; TASK_ARCHIVED names restore and --discard", async () => {
    hub.replies.push(error(401, "CREDENTIAL_INVALID"));
    const unauthorized = await exportNew();
    expect(unauthorized.out).toContain(`linkwell configure --rotate ${B1}`);
    await run(["export", "--discard", taskIdOf(unauthorized.out)]);
    hub.replies.push(error(409, "TASK_ARCHIVED"));
    const archived = await exportNew();
    expect(archived.out).toMatch(/restore/i);
    expect(archived.out).toContain(`--discard ${taskIdOf(archived.out)}`);
  });

  it("continues from the server's latestRevisionNo after a revision 409", async () => {
    const taskId = taskIdOf((await exportNew()).out);
    hub.replies.push(error(409, "REVISION_OUT_OF_ORDER", { latestRevisionNo: 3 }));
    const refused = await run(["export", "--task", taskId], { stdin: content({ summary: "Second." }) });
    expect(refused.code).toBe(4);
    expect(refused.out).toContain(`linkwell export --task ${taskId}`);
    expect((await run(["export", "--task", taskId], { stdin: content({ summary: "Third." }) })).code).toBe(0);
    expect(hub.received.at(-1)?.json.artifactRevision).toBe(4);
  });
});

describe("--discard", () => {
  beforeEach(async () => { await configure(); });

  it("rejects the unconfirmed revision so --new may run, and refuses when nothing is unconfirmed", async () => {
    hub.replies.push(error(401, "CREDENTIAL_INVALID"));
    const taskId = taskIdOf((await exportNew()).out);
    const discarded = await run(["export", "--discard", taskId]);
    expect(discarded.code).toBe(0);
    expect(discarded.out).not.toMatch(/may already be stored/i);
    expect((await run(["export", "--discard", taskId])).code).toBe(2);
    expect((await exportNew(content({ title: "Next" }))).code).toBe(0);
  });

  it.each([["a timeout", "timeout" as const], ["a 502", error(502, "BAD_GATEWAY")]])("warns after %s that the revision may already be stored", async (_name, reply) => {
    hub.replies.push(reply);
    const taskId = taskIdOf((await exportNew()).out);
    const discarded = await run(["export", "--discard", taskId]);
    expect(discarded.out).toMatch(/may already be stored/i);
    expect(discarded.out).toContain(`--retry ${taskId}`);
  });

  it("still warns after a timeout followed by a --retry answered 401", async () => {
    hub.replies.push("timeout", error(401, "CREDENTIAL_INVALID"));
    const taskId = taskIdOf((await exportNew()).out);
    expect((await run(["export", "--retry", taskId])).code).toBe(4);
    expect((await run(["export", "--discard", taskId])).out).toMatch(/may already be stored/i);
  });
});

describe("bindings", () => {
  beforeEach(async () => { await configure(); });

  it("a revoked binding: reconfigure, recorded-binding refusal, discard, then --new under the new binding", async () => {
    hub.replies.push(error(401, "CREDENTIAL_INVALID"));
    const taskId = taskIdOf((await exportNew()).out);
    await run(["configure", "--hub-url", hub.url, "--binding-id", B2, "--allow-insecure-localhost"], { stdin: TOKEN2 });
    hub.bindingId = B2;
    expect((await exportNew(content({ title: "New" }))).code).toBe(2);
    const retry = await run(["export", "--retry", taskId]);
    expect(retry.code).toBe(2);
    expect(retry.out).toContain(B1);
    expect(retry.out).toContain(B2);
    expect(retry.out).toContain(`--discard ${taskId}`);
    expect((await run(["export", "--discard", taskId])).code).toBe(0);
    expect((await exportNew(content({ title: "New" }))).code).toBe(0);
    expect(hub.received.at(-1)?.token).toBe(TOKEN2);
  });

  it("a response bindingId mismatch rejects the revision under the server's binding", async () => {
    hub.replies.push(ok(201, B2));
    const result = await exportNew();
    expect(result.code).toBe(4);
    expect(result.out).toContain(B1);
    expect(result.out).toContain(B2);
    expect(result.out).toContain(`linkwell configure --rotate ${B1}`);
    const taskId = taskIdOf(result.out);
    expect((await run(["export", "--retry", taskId])).out).toMatch(/no unconfirmed revision/i);
    await run(["configure", "--rotate", B1], { stdin: TOKEN2 });
    const continued = await run(["export", "--task", taskId], { stdin: content({ summary: "Later." }) });
    expect(continued.code).toBe(2);
    expect(continued.out).toContain(B2);
    expect((await exportNew(content({ title: "Next" }))).code).toBe(0);
    expect(hub.received).toHaveLength(2);
  });
});

describe("revision numbers and state", () => {
  beforeEach(async () => { await configure(); });

  it("reuses a rejected revision number, replacing its file", async () => {
    const taskId = taskIdOf((await exportNew()).out);
    hub.replies.push(error(403, "SCOPE_DENIED"));
    expect((await run(["export", "--task", taskId], { stdin: content({ summary: "Two." }) })).code).toBe(4);
    expect((await run(["export", "--task", taskId], { stdin: content({ summary: "Two again." }) })).code).toBe(0);
    expect(hub.received.slice(1).map((r) => [r.json.artifactRevision, r.json.summary])).toEqual([[2, "Two."], [2, "Two again."]]);
    expect(savedRevisions().map((file) => path.basename(file)).sort()).toEqual(["rev-1.json", "rev-2.json"]);
  });

  it("sends revision 1 again when revision 1 was rejected and nothing newer is known", async () => {
    hub.replies.push(error(422, "INVALID_ARTIFACT"));
    const taskId = taskIdOf((await exportNew()).out);
    expect((await run(["export", "--task", taskId], { stdin: content({ summary: "Fixed." }) })).code).toBe(0);
    expect(hub.received.map((r) => r.json.artifactRevision)).toEqual([1, 1]);
  });

  it("--task waits for confirmation, then adds revision 2 and leaves revision 1 unchanged", async () => {
    hub.replies.push(error(503, "WORKSPACE_BUSY"));
    const first = await exportNew();
    expect(first.code).toBe(3);
    const taskId = taskIdOf(first.out);
    expect((await run(["export", "--task", taskId], { stdin: content({ summary: "Two." }) })).code).toBe(2);
    expect((await run(["export", "--retry", taskId])).code).toBe(0);
    const before = readFileSync(savedRevisions()[0]);
    expect((await run(["export", "--task", taskId], { stdin: content({ summary: "Two." }) })).code).toBe(0);
    expect(hub.received.at(-1)?.json.artifactRevision).toBe(2);
    expect(readFileSync(savedRevisions().find((f) => f.endsWith("rev-1.json"))!).equals(before)).toBe(true);
  });

  it("knows tasks only under their own key, and survives a lost state directory", async () => {
    const taskId = taskIdOf((await exportNew()).out);
    await run(["configure", "--profile", "other", "--hub-url", hub.url, "--binding-id", B1, "--allow-insecure-localhost"]);
    expect((await run(["export", "--task", taskId, "--profile", "other"], { stdin: content() })).code).toBe(2);
    rmSync(path.join(home, ".local", "state", "linkwell"), { recursive: true, force: true });
    expect(savedRevisions()).toEqual([]);
    expect((await run(["export", "--task", taskId], { stdin: content() })).code).toBe(2);
    expect((await run(["export", "--retry", taskId])).code).toBe(2);
    expect((await exportNew()).code).toBe(0);
  });

  it("refuses to send a hand-edited saved revision", async () => {
    hub.replies.push(error(503, "WORKSPACE_BUSY"));
    const taskId = taskIdOf((await exportNew()).out);
    const [saved] = savedRevisions();
    writeFileSync(saved, readFileSync(saved, "utf8").replace(minimal.title, "Edited"));
    expect((await run(["export", "--retry", taskId])).code).toBe(2);
    expect(hub.received).toHaveLength(1);
  });

  it("--retry with nothing unconfirmed exits 0, and an unknown task exits 2", async () => {
    const taskId = taskIdOf((await exportNew()).out);
    expect((await run(["export", "--retry", taskId])).code).toBe(0);
    expect((await run(["export", "--retry", crypto.randomUUID()])).code).toBe(2);
    expect((await run(["export", "--task", crypto.randomUUID()], { stdin: content() })).code).toBe(2);
  });
});

describe("response codes", () => {
  beforeEach(async () => { await configure(); });

  it.each([400, 403, 405, 422])("%i exits 4", async (status) => {
    hub.replies.push(error(status, "X"));
    expect((await exportNew()).code).toBe(4);
  });

  it.each([500, 502, 503, 504])("%i exits 3 and names --retry", async (status) => {
    hub.replies.push(error(status, "X"));
    const result = await exportNew();
    expect(result.code).toBe(3);
    expect(result.out).toContain(`linkwell export --retry ${taskIdOf(result.out)}`);
  });

  it("200 prints the URL, Task ID and --task command", async () => {
    hub.replies.push(ok(200));
    const result = await exportNew();
    expect(result.code).toBe(0);
    expect(result.out).toContain("Task ID:");
    expect(result.out).toContain("linkwell export --task");
  });

  it("an unreachable Hub exits 3", async () => {
    expect((await run(["configure", "--hub-url", "http://127.0.0.1:9", "--binding-id", B1, "--allow-insecure-localhost"], { stdin: TOKEN })).code).toBe(0);
    expect((await exportNew()).code).toBe(3);
  });
});

describe("hostile or damaged input (pre-merge review)", () => {
  beforeEach(async () => { await configure(); });

  it("prints no terminal control characters a server put in its answer", async () => {
    hub.replies.push({ status: 201, body: { taskResultId: "tr", revisionNo: 1, bindingId: B1, url: "/w/w1/tasks/tr\u001b]0;pwned\u0007\u001b[2J" } });
    const accepted = await exportNew();
    expect(accepted.code).toBe(0);
    hub.replies.push(error(422, "INVALID_ARTIFACT", { message: "bad\u001b[31m red\u009b" }));
    const rejected = await run(["export", "--task", taskIdOf(accepted.out)], { stdin: content({ title: "Second" }) });
    for (const out of [accepted.out, rejected.out]) expect(out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
  });

  it.each(["--retry", "--task", "--discard"])("refuses %s with something that is not a Task ID, reading nothing", async (flag) => {
    const outside = path.join(home, "outside");
    mkdirSync(outside);
    writeFileSync(path.join(outside, "meta.json"), "{}");
    const result = await run(["export", flag, "../../../../outside"], { stdin: content() });
    expect(result.code).toBe(2);
    expect(result.out).toContain("not a Task ID");
    expect(hub.received).toHaveLength(0);
  });

  it("names unreadable saved state as the user's to fix, not as bad content", async () => {
    const first = await exportNew();
    const metas = filesUnder(home).filter((file) => file.endsWith("meta.json"));
    writeFileSync(metas[0], "{ not json");
    const result = await exportNew();
    expect(result.code).toBe(4);
    expect(result.out).toContain(path.dirname(metas[0]));
    expect(result.out).not.toContain("SyntaxError");
    expect(first.code).toBe(0);
  });
});
