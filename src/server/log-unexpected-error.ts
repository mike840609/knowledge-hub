const FRAMES = 8;

/**
 * Leaves a trace of an error a route answers as a bare 500. A driver's message can carry the statement
 * and its values — a title, a document's text — so the message is never written: only the class, the
 * code, and where it was thrown.
 */
export function logUnexpectedError(label: string, error: unknown): void {
  if (!(error instanceof Error)) {
    console.error(label, "UnknownError");
    return;
  }
  const code = (error as { code?: unknown }).code;
  console.error(label, error.name, typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code) ? code : "-", frames(error));
}

/** The stack repeats the message, whose own lines may look like frames; without a sure cut nothing is kept. */
function frames(error: Error): string {
  const { stack, message } = error;
  if (!stack) return "";
  const at = message ? stack.indexOf(message) : 0;
  if (at < 0) return "";
  return stack.slice(at + message.length).split("\n").filter((line) => /^\s+at /.test(line)).slice(0, FRAMES).join("\n");
}
