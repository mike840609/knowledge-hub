import { printJson } from "./output.mjs";
import { decodeExportProfile, EXIT, printable, profileOption, Refusal, timeoutMs } from "./export.mjs";
import { checkHubUrl, configKey, readConfig, readCredential } from "./project-config.mjs";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value) => typeof value === "string";
/** C0 and C1 controls except tab, newline and carriage return; Markdown keeps those byte for byte. */
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

export function context(flags) {
  const project = readConfig(configKey(flags.profile));
  if (!project) throw new Refusal(`Export is not configured${flags.profile ? ` for profile ${flags.profile}` : ""}. Run the \`knowledge-hub configure\` command from the Knowledge Hub setup page first.`);
  return project;
}

/** One credential-authenticated call; a redirect is never followed, so the token reaches no other host. */
export async function request(project, method, path, body) {
  const token = readCredential(project.bindingId);
  if (!token) throw new Refusal(`No credential is stored for binding ${project.bindingId}. Run \`knowledge-hub configure --rotate ${project.bindingId}\`.`);
  const problem = checkHubUrl(project.hubUrl, project.allowInsecureLocalhost);
  if (problem) throw new Refusal(problem);
  try {
    const response = await fetch(`${project.hubUrl}${path}`, {
      method,
      headers: { "x-knowledge-hub-export-token": token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs()),
    });
    const answer = await response.json().catch(() => null);
    return { status: response.status, body: answer };
  } catch {
    return { status: 0, body: null };
  }
}

const get = (project, path) => request(project, "GET", path);

/** The fields search prints; anything else is not Knowledge Hub's answer. */
function searchAnswer(body) {
  return isObject(body)
    && Array.isArray(body.hits)
    && body.hits.every((hit) => isObject(hit)
      && isString(hit.id) && isString(hit.title) && isString(hit.snippet)
      && (hit.path === null || isString(hit.path)))
    && typeof body.hasMore === "boolean";
}

/** The fields the route promises on a Task Result; the whole answer is printed as JSON. */
function taskAnswer(body) {
  return isObject(body)
    && isString(body.taskResultId)
    && Number.isSafeInteger(body.revisionNo) && body.revisionNo > 0
    && isObject(body.content)
    && Array.isArray(body.references);
}

export function untrusted() {
  console.error("The answer (200) did not come from Knowledge Hub's read API.");
  return EXIT.RETRYABLE;
}

/** Status to exit code, with the exact next step where the owner must act. */
export function failure(project, status, body, profile) {
  const code = isString(body?.error?.code) ? body.error.code : "";
  const message = isString(body?.error?.message) ? body.error.message : "";
  const detail = `${status}${code ? ` ${printable(code)}` : ""}${message ? `: ${printable(message)}` : ""}`;

  if (status === 401 || status === 403) {
    console.error(`Knowledge Hub refused the request (${detail}).`);
    console.error(`Run: knowledge-hub configure --rotate ${project.bindingId}`);
    return EXIT.ACTION;
  }
  if (status === 404) {
    console.error("Not found.");
    return EXIT.ACTION;
  }
  if (status === 409) {
    const candidates = Array.isArray(body?.error?.candidateDocumentIds)
      ? body.error.candidateDocumentIds.filter((id) => isString(id))
      : [];
    console.error(`The reference matches several documents (${detail}).`);
    for (const id of candidates) console.error(`knowledge-hub read ${printable(id)}${profileOption(profile)}`);
    return EXIT.ACTION;
  }
  if (status === 413) {
    console.error(`The content is too large to read (${detail}).`);
    return EXIT.ACTION;
  }
  if (status === 422) {
    console.error(`Knowledge Hub refused the request (${detail}).`);
    return EXIT.REFUSED;
  }
  if (status === 0) {
    console.error("No answer from Knowledge Hub (network error or timeout).");
    return EXIT.RETRYABLE;
  }
  if (status >= 300 && status < 400) {
    console.error(`Knowledge Hub answered with a redirect (${status}); it was not followed.`);
    return EXIT.RETRYABLE;
  }
  if (status >= 500 && code && message) {
    console.error(`Knowledge Hub answered ${status} (${printable(code)}: ${printable(message)}).`);
    return EXIT.RETRYABLE;
  }
  console.error(`Knowledge Hub answered ${status}.`);
  return EXIT.RETRYABLE;
}

export async function runSearch(flags, words) {
  try {
    flags = decodeExportProfile(flags);
    const project = context(flags);
    const kind = flags.tasks ? "tasks" : "documents";
    const query = new URLSearchParams({ q: words.join(" "), kind });
    const { status, body } = await get(project, `/api/agent/search?${query}`);
    if (status !== 200) return failure(project, status, body, flags.profile);
    if (!searchAnswer(body) || body.kind !== kind) return untrusted();
    if (flags.json) {
      const hits = body.hits.map(({ id, path, title, snippet }) => ({ id, path, title, snippet }));
      printJson({ kind, hits, hasMore: body.hasMore });
      return EXIT.OK;
    }
    if (body.hits.length === 0) console.log("No results.");
    for (const hit of body.hits) {
      console.log(`${printable(hit.id)}\t${hit.path === null ? "-" : printable(hit.path)}\t${printable(hit.title)}`);
      console.log(`    ${printable(hit.snippet)}`);
    }
    if (body.hasMore) console.log("More results exist. Narrow the search.");
    return EXIT.OK;
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(error.message);
      return EXIT.REFUSED;
    }
    throw error;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refKey = (ref) => UUID.test(ref) ? ref.toLowerCase() : ref;

function documentAnswer(body, refs) {
  if (!isObject(body) || !isString(body.markdown)) return false;
  if (refs.length > 1) return batchAnswer(body, refs);
  return isString(body.documentId) && body.documentId.length > 0
    && (!UUID.test(refs[0]) || refKey(body.documentId) === refKey(refs[0]));
}

// A pre-batch Hub will silently return just the first ref. Fail closed on
// that response and on any partial, repeated or out-of-order document IDs.
function batchAnswer(body, refs) {
  const ids = body.documentIds;
  return Array.isArray(ids) && ids.length === refs.length
    && ids.every((id, i) => isString(id) && UUID.test(id) && (!UUID.test(refs[i]) || refKey(id) === refKey(refs[i])))
    && new Set(ids.map(refKey)).size === refs.length;
}

export async function runRead(flags, refs) {
  try {
    flags = decodeExportProfile(flags);
    if (flags.batch && (refs.some(ref => !ref || ref.length > 1024) || new Set(refs.map(refKey)).size !== refs.length)) {
      throw new Refusal("Select each document once using paths or IDs of 1–1024 characters.");
    }
    const project = context(flags);
    const query = new URLSearchParams();
    for (const ref of refs) query.append(flags.task ? "id" : "ref", ref);
    const path = flags.task ? `/api/agent/tasks?${query}` : `/api/agent/documents?${query}`;
    const { status, body } = await get(project, path);
    if (status === 200) {
      if (flags.task) {
        if (!taskAnswer(body) || refKey(body.taskResultId) !== refKey(refs[0])) return untrusted();
        if (flags.json) {
          const { taskResultId, revisionNo, content, references } = body;
          printJson({ taskResultId, revisionNo, content, references });
        } else console.log(JSON.stringify(body, null, 2));
      } else {
        if (flags.batch && isString(body?.documentId) && !body.documentIds) {
          console.error("The Hub returned only one document. Check that the server supports read --batch.");
          return EXIT.RETRYABLE;
        }
        if (!documentAnswer(body, refs)) return untrusted();
        if (flags.json) {
          const { documentId, documentIds, markdown } = body;
          printJson(flags.batch ? { documentIds, markdown } : { documentId, markdown });
        } else process.stdout.write(body.markdown.replace(CONTROL_CHARACTERS, ""));
      }
      return EXIT.OK;
    }
    // Node may report 431 for a long request target before the route runs.
    if (flags.batch && (status === 414 || status === 431)) {
      console.error("The request is too long. Use document IDs or select fewer documents.");
      return EXIT.ACTION;
    }
    if (!flags.batch && status === 404) {
      console.error(flags.task ? "Not found. If this is a document ID, drop --task." : "Not found. If this is a Task Result ID, add --task.");
      return EXIT.ACTION;
    }
    return failure(project, status, body, flags.profile);
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(error.message);
      return EXIT.REFUSED;
    }
    throw error;
  }
}
