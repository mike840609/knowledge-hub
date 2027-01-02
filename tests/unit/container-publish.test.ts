import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse } from "yaml";

const bashTest = it.skipIf(process.platform === "win32");
const workflow = parse(readFileSync(".github/workflows/container.yml", "utf8"));
const publish = workflow.jobs.publish.steps.find((step: { run?: string }) => step.run?.includes("docker login")).run;
const image = "ghcr.io/example/fixture";
const ref = image + ":sha-abc123";
const digest = "sha256:" + "a".repeat(64);

// Execute the actual publish step with only Bash builtins and fake commands.
// No inherited credentials or executable search path, even if Docker is installed.
const commands = `
docker() {
  echo "$*" >> calls
  case "$1 $2" in
    "image load") ;;
    "image inspect") if [[ $5 == *-amd64 ]]; then echo linux/amd64; else echo linux/arm64; fi ;;
    "login ghcr.io") read -r token && [[ "$token" == "$GH_TOKEN" && $5 == --password-stdin ]] ;;
    "push "*)
      if [[ $2 == *-"$ARCH" ]]; then
        local n=0
        if [[ -f counter ]]; then read -r n < counter; fi
        echo "$((n + 1))" > counter
        if (( n < FAILURES )); then
          echo "https://registry.invalid/upload?signature=$GH_TOKEN" >&2
          echo "$ERROR" >&2
          return 1
        fi
      fi
      echo "$2: digest: $DIGEST size: 512" ;;
    "buildx imagetools") if [[ $3 == inspect ]]; then echo "$PLATFORMS"; fi ;;
    *) return 90 ;;
  esac
}
gh() { echo "$*" >> calls; echo "$MAIN_SHA"; }
jq() { read -r platforms && [[ $platforms == both ]]; }
sleep() { echo "sleep $1" >> calls; }
`;

function run(error: string, options: Record<string, string> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "kh-publish-"));
  try {
    const result = spawnSync("/bin/bash", ["-c", commands + publish], {
      cwd, encoding: "utf8", timeout: 5000,
      env: {
        NODE_ENV: "test", PATH: cwd, IMAGE: image, GITHUB_SHA: "abc123", GITHUB_REPOSITORY: "example/fixture",
        GITHUB_ACTOR: "fixture", GH_TOKEN: "fake-private-token", DIGEST: digest,
        ARCH: "arm64", ERROR: error, FAILURES: "1", MAIN_SHA: "abc123", PLATFORMS: "both", ...options,
      },
    });
    const calls = readFileSync(join(cwd, "calls"), "utf8").trim().split("\n");
    return {
      status: result.status, output: result.stdout + result.stderr, calls,
      pushes: calls.filter(call => call.startsWith("push ")),
      waits: calls.filter(call => call.startsWith("sleep ")),
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

bashTest.each([
  "unexpected status from PUT request: 400 Bad Request\nunknown blob",
  "blob unknown to registry",
  "unexpected status from PUT request to https://registry.invalid/v2/: 502 Bad Gateway",
  "received unexpected HTTP status: 503 Service Unavailable",
  "read tcp: connection reset by peer",
  "net/http: TLS handshake timeout",
  "unexpected EOF",
  "net/http: request canceled while waiting for connection (Client.Timeout exceeded while awaiting headers)",
  "dial tcp: lookup ghcr.io: temporary failure in name resolution",
])("retries only the failed platform on %s, then publishes the checked manifest", error => {
  const result = run(error);
  expect(result.status).toBe(0);
  expect(result.pushes).toEqual([`push ${ref}-amd64`, `push ${ref}-arm64`, `push ${ref}-arm64`]);
  expect(result.waits).toEqual(["sleep 5"]);
  expect(result.output).not.toContain("fake-private-token");
  expect(result.output).toContain(digest);
  expect(result.calls.slice(-4)).toEqual([
    `buildx imagetools create -t ${ref} ${ref}-amd64 ${ref}-arm64`,
    `buildx imagetools inspect --raw ${ref}`,
    "api repos/example/fixture/commits/main --jq .sha",
    `buildx imagetools create -t ${image}:main ${ref}`,
  ]);
});

bashTest("bounds retries and leaves both manifests untouched on exhaustion", () => {
  const result = run("BLOB_UNKNOWN", { ARCH: "amd64", FAILURES: "5" });
  expect(result.status).toBe(1);
  expect(result.pushes).toEqual(Array(3).fill(`push ${ref}-amd64`));
  expect(result.waits).toEqual(["sleep 5", "sleep 10"]);
  expect(result.calls.join("\n")).not.toContain("imagetools");
  expect(result.output).not.toContain("fake-private-token");
});

bashTest.each([
  "unauthorized: authentication required",
  "denied: connection reset by peer",
  "HTTP 403: unexpected EOF",
  "manifest invalid",
  "invalid tag",
  "HTTP 404",
])(
  "stops immediately without printing a registry reply on %s", error => {
    const result = run(error);
    expect(result.status).toBe(1);
    expect(result.pushes).toHaveLength(2);
    expect(result.waits).toEqual([]);
    expect(result.calls.join("\n")).not.toContain("imagetools");
    expect(result.output).not.toContain("fake-private-token");
  },
);

bashTest("rechecks main after retries and never promotes a stale or incomplete manifest", () => {
  const stale = run("i/o timeout", { FAILURES: "2", MAIN_SHA: "newer" });
  expect(stale.status).toBe(0);
  expect(stale.waits).toEqual(["sleep 5", "sleep 10"]);
  expect(stale.calls.at(-1)).toContain("commits/main");
  const incomplete = run("", { FAILURES: "0", PLATFORMS: "one" });
  expect(incomplete.status).toBe(1);
  expect(incomplete.calls.at(-1)).toBe(`buildx imagetools inspect --raw ${ref}`);
});
