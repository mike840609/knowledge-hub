#!/usr/bin/env node
import { configure, status, UsageError } from "../src/configure.mjs";
import { runExport } from "../src/export.mjs";
import { runFeedback } from "../src/feedback.mjs";
import { installAgent } from "../src/install-agent.mjs";
import { runRead, runSearch } from "../src/read.mjs";
import { runDocAttach, runDocList, runDocNew, runDocPull, runDocUpdate } from "../src/doc.mjs";

// Check names before consuming a value. A typo must never select the
// default profile or turn a client-specific install into a full install.
const PROFILE = ["profile", "profile-b64"];
const VALUES_BY_COMMAND = {
  configure: ["hub-url", "binding-id", "rotate", "token", "from", "profile"],
  export: ["task", "retry", "discard", ...PROFILE],
  doc: ["file", "title", "agent", "base", "doc", "out", ...PROFILE],
  "install-agent": [],
};

// `--task` is a value flag on export and a boolean on read.
const BOOLEAN_BY_COMMAND = {
  configure: new Set(["allow-insecure-localhost"]),
  export: new Set(["new"]),
  "install-agent": new Set(["claude", "opencode", "codex", "force"]),
  search: new Set(["tasks", "json"]),
  read: new Set(["task", "batch", "json"]),
  feedback: new Set(["all", "json"]),
  doc: new Set(["new-document", "replace", "json"]),
  status: new Set(["json"]),
};

/** `--name value` and `--flag`; positional words only where a command takes them. */
function parse(args, command, positionals) {
  const flags = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--" && positionals) {
      positionals.push(...args.slice(index + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      if (!positionals) throw new UsageError(`Unexpected argument: ${arg.length > 40 ? `${arg.slice(0, 8)}…` : arg}`);
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    // `--token=<secret>` must not come back in an error message.
    if (name.includes("=")) throw new UsageError("Write flags as --name value, not --name=value.");
    if (BOOLEAN_BY_COMMAND[command].has(name)) flags[name] = true;
    else {
      if (!(VALUES_BY_COMMAND[command] ?? PROFILE).includes(name)) throw new UsageError(`${command} does not take --${name}.`);
      const value = args[index + 1];
      if (value === undefined || value.startsWith("--")) throw new UsageError(`--${name} needs a value.`);
      flags[name] = value;
      index += 1;
    }
  }
  return flags;
}

const HELP = `knowledge-hub <command>
  configure [--hub-url <url>] [--binding-id <id>] [--token <token>] [--profile <name>] [--allow-insecure-localhost]
  configure --rotate <bindingId> [--token <token>]
  export --new | --retry <taskId> | --task <taskId> | --discard <taskId>  [--profile <name> | --profile-b64 <encoded>]
  search <words> [--tasks] [--json] [--profile <name>]
  read <path | documentId | taskResultId> [--task] [--json] [--profile <name>]
  read --batch <path-or-id> <path-or-id> ... [--json] [--profile <name>]
  doc new --file <path> [--title <title>] [--agent <name>] [--new-document] [--profile <name>]
  doc update --file <path> [--base <revisionId>] [--title <title>] [--agent <name>] [--profile <name>]
  doc attach --doc <documentId> --base <revisionId> --file <path> [--replace] [--profile <name>]
  doc pull <documentId> --out <path> [--profile <name>]
  doc list [--json] [--profile <name>]
  feedback <documentId> [--all] [--json] [--profile <name>]
  status [--json] [--profile <name>]
  install-agent [--claude] [--opencode] [--codex] [--force]`;

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === "configure") return await configure(parse(rest, command));
    if (command === "export") return await runExport(parse(rest, command));
    if (command === "search") {
      const words = [];
      const flags = parse(rest, command, words);
      if (words.length === 0) throw new UsageError("Use: knowledge-hub search <words> [--tasks] [--json] [--profile <name>]");
      return await runSearch(flags, words);
    }
    if (command === "read") {
      const refs = [];
      const flags = parse(rest, command, refs);
      if (flags.batch) {
        if (flags.task || refs.length < 2 || refs.length > 20) {
          throw new UsageError("Use: knowledge-hub read --batch <path-or-id> <path-or-id> ... (2–20 documents)");
        }
      } else if (refs.length !== 1) {
        throw new UsageError("Use: knowledge-hub read <path | documentId | taskResultId> [--task] [--json] [--profile <name>]");
      }
      return await runRead(flags, refs);
    }
    if (command === "doc") {
      const [sub, ...flags] = rest;
      if (!["new", "update", "attach", "pull", "list"].includes(sub)) throw new UsageError("Use: knowledge-hub doc new|update|attach|pull|list");
      if (sub === "pull") {
        const refs = [];
        const parsed = parse(flags, command, refs);
        for (const name of Object.keys(parsed)) {
          if (!["out", "profile", "profile-b64"].includes(name)) throw new UsageError(`doc pull does not take --${name}.`);
        }
        if (refs.length !== 1) throw new UsageError("Use: knowledge-hub doc pull <documentId> --out <path> [--profile <name>]");
        return await runDocPull(parsed, refs[0]);
      }
      const parsed = parse(flags, command);
      const allowed = { new: ["file", "title", "agent", "new-document"], update: ["file", "base", "title", "agent"], attach: ["doc", "base", "file", "replace"], list: ["json"] }[sub];
      for (const name of Object.keys(parsed)) {
        if (!allowed.includes(name) && name !== "profile" && name !== "profile-b64") throw new UsageError(`doc ${sub} does not take --${name}.`);
      }
      return await { new: runDocNew, update: runDocUpdate, attach: runDocAttach, list: runDocList }[sub](parsed);
    }
    if (command === "feedback") {
      const refs = [];
      const flags = parse(rest, command, refs);
      if (refs.length !== 1) throw new UsageError("Use: knowledge-hub feedback <documentId> [--all] [--json] [--profile <name>]");
      return await runFeedback(flags, refs[0]);
    }
    if (command === "status") return status(parse(rest, command));
    if (command === "install-agent") return installAgent(parse(rest, command));
    console.log(HELP);
    return command === undefined || command === "help" || command === "--help" ? 0 : 2;
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      return 2;
    }
    console.error(`knowledge-hub failed: ${error instanceof Error ? error.name : "unknown error"}`);
    return 2;
  }
}

process.exitCode = await main();
