import { originOf } from "@/shared/error-origin";

const FRAMES = 8;
const LEVELS = 4;
const NAME = /^[A-Za-z_$][\w$]{0,63}$/;
const CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
/** A place in a file, or one of V8's own: `(<anonymous>)`, `(native)`, `(index 0)`. */
const FRAME = /^\s+at .*(?::\d+:\d+\)?|\((?:<anonymous>|native|index \d+)\))$/;

/**
 * Leaves a trace of an error a route answers as a bare 500. A driver's message can carry the statement
 * and its values — a title, a document's text — so no message is ever written: only the class, the
 * code and where it was thrown, of the error and of those it stands for.
 */
export function logUnexpectedError(label: string, error: unknown): void {
  let trace = "UnknownError";
  try {
    trace = describe(error);
  } catch {
    // An error whose own properties throw must not take the answer with it.
  }
  console.error(label, trace);
}

function describe(error: unknown): string {
  const levels: string[] = [];
  for (let current = error; current instanceof Error && levels.length < LEVELS; current = originOf(current) ?? current.cause) {
    const { name, code } = current as { name: unknown; code?: unknown };
    const head = [
      typeof name === "string" && NAME.test(name) ? name : "Error",
      typeof code === "string" && CODE.test(code) ? code : "-",
    ].join(" ");
    levels.push([head, ...frames(current)].join("\n"));
  }
  return levels.join("\nfrom ") || "UnknownError";
}

/** The stack repeats the message, whose own lines may look like frames. Where its end is not certain nothing is kept. */
function frames(error: Error): string[] {
  const { stack, message } = error as { stack: unknown; message: unknown };
  if (typeof stack !== "string" || typeof message !== "string") return [];
  const at = message ? stack.indexOf(message) : stack.search(/\n|$/);
  // Without a message the first line is the class alone, which source maps write with its colon.
  if (at < 0 || (!message && !NAME.test(stack.slice(0, at).replace(/: ?$/, "")))) return [];
  const rest = stack.slice(at + message.length);
  // The message was changed after the stack was written: what follows may be the rest of the old one.
  if (rest && !rest.startsWith("\n")) return [];
  return rest.split("\n").filter((line) => FRAME.test(line)).slice(0, FRAMES);
}
