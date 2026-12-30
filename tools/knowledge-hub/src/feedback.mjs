import { printJson } from "./output.mjs";
import { decodeExportProfile, EXIT, profileOption, Refusal } from "./export.mjs";
import { context, failure, request, untrusted } from "./read.mjs";

export async function runFeedback(flags, documentId) {
  try {
    flags = decodeExportProfile(flags);
    const project = context(flags);
    const query = new URLSearchParams({ id: documentId, ...(flags.all ? { all: "1" } : {}) });
    const { status, body } = await request(project, "GET", `/api/agent/agent-documents?${query}`);
    if (status === 404) {
      console.error(`Not found. Check the document ID with \`knowledge-hub doc list${profileOption(flags.profile)}\`.`);
      return EXIT.ACTION;
    }
    if (status === 413) {
      console.error(`There are too many discussions to return: resolve threads that are done in Knowledge Hub${flags.all ? " or run it without --all" : ""}, then run the command again.`);
      return EXIT.ACTION;
    }
    if (status !== 200) return failure(project, status, body, flags.profile);
    if (typeof body !== "object" || body === null || typeof body.documentId !== "string" || typeof body.revisionId !== "string" || !Array.isArray(body.threads)) return untrusted();
    if (flags.json) {
      if (body.documentId.toLowerCase() !== documentId.toLowerCase()) return untrusted();
      printJson({ documentId: body.documentId, revisionId: body.revisionId, threads: body.threads });
    } else console.log(body.threads.length === 0 ? "No discussions." : JSON.stringify(body, null, 2));
    return EXIT.OK;
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(error.message);
      return EXIT.REFUSED;
    }
    throw error;
  }
}
