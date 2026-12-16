import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

function check(ok, message) {
  console.log(`${ok ? "OK" : "FAIL"}  ${message}`);
  if (!ok) process.exitCode = 1;
}

function run(command, ...args) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 10000 });
  return result.status === 0 ? result.stdout.trim() : "";
}

const pinned = readFileSync(".node-version", "utf8").trim();
const [major, minor] = process.versions.node.split(".").map(Number);
check((major === 20 && minor >= 19) || (major > 20 && major < 25),
  `Node ${process.versions.node} (CI uses ${pinned}, supported >=20.19.0 <25)`);
check(run("git", "--version"), "Git available");
const pnpm = run("pnpm", "--version");
const npm = run("npm", "--version");
check(npm, `npm ${npm || "missing"} (used by the CLI pack step)`);
console.log(/^12\./.test(pnpm) ? `Setup uses pnpm ${pnpm}` : "Setup falls back to npm ci");
check(run("docker", "info", "--format", "{{.ServerVersion}}"), "Docker daemon reachable");
check(run("docker", "compose", "up", "--help").includes("--wait"), "Docker Compose supports up --wait");
check(run("docker", "compose", "config", "--services").split("\n").includes("mariadb"),
  "Development Compose configuration includes mariadb");
if (process.exitCode) console.error("See docs/getting-started.md and docs/troubleshooting.md.");
