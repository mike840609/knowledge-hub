import { originOf } from "@/shared/error-origin";

const FRAMES = 8;
const LEVELS = 4;
const NAME = /^[A-Za-z_$][\w$]{0,63}$/;
const CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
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
  try {
    console.error(label, trace);
  } catch {
    // The caller must still receive the generic response if the log sink fails.
  }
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

/**
 * A formatted stack may contain an earlier, longer message whose lines look
 * exactly like frames. Take only structured V8 locations on first access.
 * Cached or custom stack strings yield no locations. Preserve Node's original
 * formatter and restore it synchronously, even if an error getter throws.
 */
function frames(error: Error): string[] {
  const format = Error.prepareStackTrace;
  if (typeof format !== "function") return [];
  const locations: string[] = [];
  try {
    Error.prepareStackTrace = (target, sites) => {
      if (target === error) {
        for (const site of sites.slice(0, FRAMES)) {
          const file = site.getFileName();
          const line = site.getLineNumber();
          const column = site.getColumnNumber();
          if (file && line && column && !site.isEval() && !/[\r\n?#]/.test(file)) {
            locations.push(`    at ${file}:${line}:${column}`);
          }
        }
      }
      return format(target, sites);
    };
    void error.stack;
  } finally {
    Error.prepareStackTrace = format;
  }
  return locations;
}
