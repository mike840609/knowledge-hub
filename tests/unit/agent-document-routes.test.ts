import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContextTooLargeError } from "@/modules/knowledge/domain/agent-context";
import { DuplicateDocumentTitleError } from "@/modules/knowledge/application/agent-document-service";
import {
  DocumentArchivedError,
  DocumentNotFoundError,
  RevisionConflictError,
  SourceArchivedError,
  SourceNotFoundError,
} from "@/modules/knowledge/domain/errors";
import { SourceReadOnlyError } from "@/modules/knowledge/domain/errors";
import { ShareLinkNotFoundError } from "@/modules/knowledge/domain/document-share-link";
import { CredentialInvalidError } from "@/modules/task-knowledge/domain/task-errors";
import { WorkspaceNotFoundError } from "@/modules/workspaces/domain/errors";
import { ContentTooLargeError, WorkspaceBusyError } from "@/shared/domain/errors";
import { MAX_DOCUMENT_FILE_JSON_BYTES } from "@/lib/markdown-limits";

const injected = vi.hoisted(() => ({
  access: { authorize: vi.fn() },
  agentDocuments: { create: vi.fn(), update: vi.fn(), list: vi.fn() },
  reviews: { queryForAgent: vi.fn(), fileForAgent: vi.fn() },
  sources: {},
}));
vi.mock("@/server/composition", () => ({
  agentDocumentServices: () => injected,
  applicationServices: () => {
    throw new Error("agent routes must not build browser services");
  },
}));
const ensure = vi.hoisted(() => ({ ensureAgentDocumentsSource: vi.fn(), findAgentDocumentsSource: vi.fn() }));
vi.mock("@/modules/sources/application/ensure-agent-documents-source", () => ensure);

import * as route from "@/app/api/agent/agent-documents/route";

const BASE = "https://km.example.com";
const TOKEN = "khx_SECRET-token-value";
const DOC = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const REV = "0192f3a4-5b6c-7d8e-9f01-23456789abce";
const SOURCE = "0192f3a4-5b6c-7d8e-9f01-23456789abcf";
const WORKSPACE = "0192f3a4-5b6c-7d8e-9f01-23456789abd0";
const HEADERS = { "x-linkwell-export-token": TOKEN };

const caller = { identity: { id: "u1" }, personalWorkspaceOnly: WORKSPACE };
const scope = { caller, workspaceId: WORKSPACE, bindingId: "b1", documentId: null };

const send = (method: string, body: unknown, headers: Record<string, string> | null = HEADERS) =>
  new Request(`${BASE}/api/agent/agent-documents`, {
    method,
    ...(headers ? { headers } : {}),
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const post = (body: unknown) => route.POST(send("POST", body));
const patch = (body: unknown) => route.PATCH(send("PATCH", body));
const get = (query: string, headers: Record<string, string> | null = HEADERS) =>
  route.GET(new Request(`${BASE}/api/agent/agent-documents${query}`, headers ? { headers } : undefined));

let logged: string[];
beforeEach(() => {
  injected.access.authorize.mockReset().mockResolvedValue(scope);
  injected.agentDocuments.create.mockReset().mockResolvedValue({ documentId: DOC, sourceId: SOURCE, revisionId: REV, revisionNo: 1 });
  injected.agentDocuments.update.mockReset().mockResolvedValue({ documentId: DOC, sourceId: SOURCE, revisionId: REV, revisionNo: 2, changed: true });
  injected.agentDocuments.list.mockReset().mockResolvedValue({ documents: [], hasMore: false });
  injected.reviews.queryForAgent.mockReset().mockResolvedValue({ documentId: DOC, revisionId: REV, threads: [] });
  injected.reviews.fileForAgent.mockReset().mockResolvedValue({ documentId: DOC, revisionId: REV, revisionNo: 1, file: "x" });
  ensure.ensureAgentDocumentsSource.mockReset().mockResolvedValue(SOURCE);
  ensure.findAgentDocumentsSource.mockReset().mockResolvedValue({ id: SOURCE, status: "ACTIVE" });
  logged = [];
  for (const method of ["log", "warn", "error", "info"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(" ")); });
  }
});
afterEach(() => { vi.restoreAllMocks(); });

const code = async (response: Response) => ((await response.json()) as { error?: { code: string } }).error?.code;
const created = () => injected.agentDocuments.create.mock.calls[0];

describe("POST /api/agent/agent-documents", () => {
  it("still accepts the old Knowledge Hub token header", async () => {
    const response = await route.POST(send("POST", { filename: "login.md", title: "Login", markdown: "Body" }, { "x-knowledge-hub-export-token": TOKEN }));
    expect(response.status).toBe(201);
  });

  it("creates in the ensured source and answers 201 with a relative url", async () => {
    const response = await post({ filename: "login.md", title: "Login", markdown: "Body" });
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ documentId: DOC, sourceId: SOURCE, revisionId: REV, revisionNo: 1, url: `/w/${WORKSPACE}/knowledge/${SOURCE}/${DOC}` });
    expect(ensure.ensureAgentDocumentsSource).toHaveBeenCalledWith(injected.sources, caller, WORKSPACE);
    expect(created()).toEqual([caller, SOURCE, { title: "Login", markdown: "Body", metadata: {}, newDocument: false }, { bindingId: "b1" }]);
  });

  it("takes the title from frontmatter, then the first H1, then the file name", async () => {
    await post({ filename: "login.md", markdown: "---\ntitle: From front\n---\n# Heading\nx" });
    expect(created()[2]).toMatchObject({ title: "From front", metadata: { title: "From front" }, markdown: "# Heading\nx" });
    injected.agentDocuments.create.mockClear();
    await post({ filename: "login.md", markdown: "# Heading\nx" });
    expect(created()[2].title).toBe("Heading");
    injected.agentDocuments.create.mockClear();
    await post({ filename: "login.md", markdown: "plain" });
    expect(created()[2].title).toBe("login");
  });

  it("still passes the file's frontmatter as metadata beside an explicit title", async () => {
    await post({ filename: "a.md", title: "Explicit", markdown: "---\nowner: me\n---\nbody" });
    expect(created()[2]).toMatchObject({ title: "Explicit", metadata: { owner: "me" } });
  });

  it("answers 422 for a 513-character frontmatter or explicit title", async () => {
    const long = "t".repeat(513);
    const front = await post({ filename: "a.md", markdown: `---\ntitle: ${long}\n---\nx` });
    expect(front.status).toBe(422);
    const explicit = await post({ filename: "a.md", title: long, markdown: "x" });
    expect(explicit.status).toBe(422);
    expect(await code(explicit)).toBe("INVALID_REQUEST");
    expect(injected.agentDocuments.create).not.toHaveBeenCalled();
  });

  it("passes the audit agent and newDocument only as the body says", async () => {
    await post({ filename: "a.md", markdown: "x", agent: "codex", newDocument: true });
    expect(created()[2].newDocument).toBe(true);
    expect(created()[3]).toEqual({ bindingId: "b1", agent: "codex" });
    expect((await post({ filename: "a.md", markdown: "x", newDocument: "yes" })).status).toBe(422);
  });

  it.each([
    [{ filename: "a.md", markdown: "x", title: 123 }],
    [{ filename: null, markdown: "x" }],
    [{ filename: "a.md", markdown: {} }],
    [{ filename: "a.md", markdown: "x", agent: 1 }],
    [{ markdown: "x" }],
    [["not", "an", "object"]],
    [{ filename: "a/b.md", markdown: "x" }],
    [{ filename: "a\\b.md", markdown: "x" }],
    [{ filename: "a.txt", markdown: "x" }],
    [{ filename: "a.md", markdown: "x", agent: "Claude Code" }],
    [{ filename: "a.md", markdown: "x", agent: "a".repeat(33) }],
    [{ filename: "a.md", markdown: "x", sourceId: SOURCE }],
    [{ filename: "a.md", markdown: "x", workspaceId: WORKSPACE }],
    [{ filename: "a.md", markdown: "x", parentId: null }],
    [{ filename: "a.md", markdown: "x", metadata: {} }],
  ])("answers 422 for %j", async (body) => {
    const response = await post(body);
    expect(response.status).toBe(422);
    expect(await code(response)).toBe("INVALID_REQUEST");
    expect(injected.agentDocuments.create).not.toHaveBeenCalled();
  });

  it("answers 422 for a body that is not JSON", async () => {
    const response = await post("{nope");
    expect(response.status).toBe(422);
    expect(await code(response)).toBe("INVALID_REQUEST");
  });

  it("answers 413 for a body over the byte cap, and for a ContentTooLargeError", async () => {
    const big = await post(`{"markdown":"${"x".repeat(MAX_DOCUMENT_FILE_JSON_BYTES + 70 * 1024)}"}`);
    expect(big.status).toBe(413);
    expect(await code(big)).toBe("CONTENT_TOO_LARGE");
    injected.agentDocuments.create.mockRejectedValueOnce(new ContentTooLargeError());
    expect((await post({ filename: "a.md", markdown: "x" })).status).toBe(413);
  });

  it("refuses every recovery-copy filename the parser recognises, on create and update, as INVALID_REQUEST 422", async () => {
    for (const filename of ["a.kh-recovery.md", "draft.kh-recovery (1).md", "draft.KH-RECOVERY.md"]) {
      for (const response of [
        await post({ filename, markdown: "x" }),
        await patch({ documentId: DOC, expectedCurrentRevisionId: REV, filename, markdown: "x" }),
      ]) {
        expect(response.status).toBe(422);
        expect(await code(response)).toBe("INVALID_REQUEST");
      }
    }
    expect(injected.agentDocuments.create).not.toHaveBeenCalled();
    expect(injected.agentDocuments.update).not.toHaveBeenCalled();
  });

  it("accepts a .md extension in any case, as the CLI does, and still refuses a recovery copy in upper case", async () => {
    for (const filename of ["README.MD", "notes.Md"]) {
      expect((await post({ filename, markdown: "x" })).status).toBe(201);
      expect((await patch({ documentId: DOC, expectedCurrentRevisionId: REV, filename, markdown: "x" })).status).toBe(200);
    }
    expect(injected.agentDocuments.create).toHaveBeenLastCalledWith(caller, SOURCE, expect.objectContaining({ title: "notes" }), expect.anything());
    const recovery = await post({ filename: "rfc.kh-recovery.MD", markdown: "x" });
    expect(recovery.status).toBe(422);
    expect(await code(recovery)).toBe("INVALID_REQUEST");
  });

  it("refuses an explicit empty or blank title on create and update as INVALID_REQUEST 422", async () => {
    for (const title of ["", "   "]) {
      for (const response of [
        await post({ filename: "a.md", title, markdown: "# From file" }),
        await patch({ documentId: DOC, expectedCurrentRevisionId: REV, filename: "a.md", title, markdown: "# From file" }),
      ]) {
        expect(response.status).toBe(422);
        expect(await code(response)).toBe("INVALID_REQUEST");
      }
    }
    expect(injected.agentDocuments.create).not.toHaveBeenCalled();
    expect(injected.agentDocuments.update).not.toHaveBeenCalled();
  });

  it("passes the update's document and base revision IDs on in lower case", async () => {
    expect((await patch({ documentId: DOC.toUpperCase(), expectedCurrentRevisionId: REV.toUpperCase(), filename: "a.md", markdown: "x" })).status).toBe(200);
    expect(injected.agentDocuments.update).toHaveBeenCalledWith(caller, expect.objectContaining({ documentId: DOC, expectedCurrentRevisionId: REV }), expect.anything());
  });

  it("refuses a body that is not valid UTF-8 as INVALID_REQUEST 422 instead of storing U+FFFD", async () => {
    const json = new TextEncoder().encode('{"filename":"a.md","markdown":"abc');
    const tail = new TextEncoder().encode('def"}');
    const body = new Uint8Array([...json, 0xff, ...tail]);
    const response = await route.POST(new Request(`${BASE}/api/agent/agent-documents`, { method: "POST", headers: HEADERS, body }));
    expect(response.status).toBe(422);
    expect(await code(response)).toBe("INVALID_REQUEST");
    expect(injected.agentDocuments.create).not.toHaveBeenCalled();
  });

  it("maps DuplicateDocumentTitleError to 409 with its candidates", async () => {
    const candidates = [{ documentId: DOC, title: "Login", revisionId: REV }];
    injected.agentDocuments.create.mockRejectedValueOnce(new DuplicateDocumentTitleError(candidates));
    const response = await post({ filename: "a.md", markdown: "x" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "DUPLICATE_TITLE", candidates } });
  });

  it("answers 401 for a missing token before any service", async () => {
    const response = await route.POST(send("POST", { filename: "a.md", markdown: "x" }, null));
    expect(response.status).toBe(401);
    expect(injected.access.authorize).not.toHaveBeenCalled();
  });

  it("maps a bad credential to 401", async () => {
    injected.access.authorize.mockRejectedValueOnce(new CredentialInvalidError());
    expect((await post({ filename: "a.md", markdown: "x" })).status).toBe(401);
  });
});

describe("PATCH /api/agent/agent-documents", () => {
  const body = { documentId: DOC, expectedCurrentRevisionId: REV, filename: "a.md", markdown: "# New\nx" };

  it("updates and answers 200 with changed and a url from the result's source", async () => {
    const response = await patch({ ...body, agent: "codex" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ documentId: DOC, sourceId: SOURCE, revisionId: REV, revisionNo: 2, changed: true, url: `/w/${WORKSPACE}/knowledge/${SOURCE}/${DOC}` });
    expect(injected.agentDocuments.update).toHaveBeenCalledWith(
      caller,
      { documentId: DOC, expectedCurrentRevisionId: REV, markdown: "# New\nx", metadata: {} },
      { bindingId: "b1", agent: "codex" },
    );
    expect(ensure.ensureAgentDocumentsSource).not.toHaveBeenCalled();
  });

  it("passes an explicit title, else the frontmatter title, else neither", async () => {
    await patch({ ...body, title: "Explicit" });
    expect(injected.agentDocuments.update.mock.calls[0][1]).toMatchObject({ title: "Explicit" });
    injected.agentDocuments.update.mockClear();
    await patch({ ...body, markdown: "---\ntitle: Front\n---\nx" });
    expect(injected.agentDocuments.update.mock.calls[0][1]).toMatchObject({ frontmatterTitle: "Front", metadata: { title: "Front" } });
    expect(injected.agentDocuments.update.mock.calls[0][1]).not.toHaveProperty("title");
    injected.agentDocuments.update.mockClear();
    await patch(body);
    expect(injected.agentDocuments.update.mock.calls[0][1]).not.toHaveProperty("title");
    expect(injected.agentDocuments.update.mock.calls[0][1]).not.toHaveProperty("frontmatterTitle");
  });

  it.each([
    [new RevisionConflictError("stale"), 409, "REVISION_CONFLICT"],
    [new SourceArchivedError(), 409, "SOURCE_ARCHIVED"],
    [new DocumentArchivedError(), 409, "DOCUMENT_ARCHIVED"],
    [new SourceReadOnlyError("read only"), 409, "SOURCE_MANAGED_READ_ONLY"],
    [new DocumentNotFoundError(), 404, "NOT_FOUND"],
    [new SourceNotFoundError(), 404, "NOT_FOUND"],
    [new WorkspaceBusyError(), 503, "WORKSPACE_BUSY"],
    [new ContentTooLargeError(), 413, "CONTENT_TOO_LARGE"],
  ])("maps %s", async (error, status, errorCode) => {
    injected.agentDocuments.update.mockRejectedValueOnce(error);
    const response = await patch(body);
    expect(response.status).toBe(status);
    expect(await code(response)).toBe(errorCode);
  });

  it.each([
    [{ ...body, documentId: 5 }],
    [{ ...body, expectedCurrentRevisionId: true }],
    [{ ...body, documentId: "not-a-uuid" }],
    [{ ...body, newDocument: true }],
    [{ ...body, sourceId: SOURCE }],
    [{ ...body, filename: "a/b.md" }],
    [{ ...body, agent: "Claude Code" }],
  ])("answers 422 for %j", async (input) => {
    expect((await patch(input)).status).toBe(422);
    expect(injected.agentDocuments.update).not.toHaveBeenCalled();
  });
});

describe("GET /api/agent/agent-documents", () => {
  it("reads feedback with queryForAgent only, and sends its result unchanged", async () => {
    const result = { documentId: DOC, revisionId: REV, threads: [{ id: "t" }] };
    injected.reviews.queryForAgent.mockResolvedValueOnce(result);
    const response = await get(`?id=${DOC}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(injected.reviews.queryForAgent).toHaveBeenCalledWith(caller, DOC, { all: false });
    expect(injected.agentDocuments.list).not.toHaveBeenCalled();
    expect(injected.reviews.fileForAgent).not.toHaveBeenCalled();
    await get(`?id=${DOC}&all=1`);
    expect(injected.reviews.queryForAgent).toHaveBeenLastCalledWith(caller, DOC, { all: true });
  });

  it("reads the document file with fileForAgent only", async () => {
    const response = await get(`?id=${DOC}&file=1`);
    expect(await response.json()).toEqual({ documentId: DOC, revisionId: REV, revisionNo: 1, file: "x" });
    expect(injected.reviews.fileForAgent).toHaveBeenCalledWith(caller, DOC);
    expect(injected.reviews.queryForAgent).not.toHaveBeenCalled();
    expect(injected.agentDocuments.list).not.toHaveBeenCalled();
  });

  it("lists through agentDocuments.list without ensuring the source, and answers empty without one", async () => {
    injected.agentDocuments.list.mockResolvedValueOnce({ documents: [{ documentId: DOC }], hasMore: true });
    const response = await get("?list=1");
    expect(await response.json()).toEqual({ documents: [{ documentId: DOC }], hasMore: true });
    expect(injected.agentDocuments.list).toHaveBeenCalledWith(caller, SOURCE);
    expect(ensure.ensureAgentDocumentsSource).not.toHaveBeenCalled();
    ensure.findAgentDocumentsSource.mockResolvedValueOnce(null);
    const empty = await get("?list=1");
    expect(await empty.json()).toEqual({ documents: [], hasMore: false });
    expect(injected.agentDocuments.list).toHaveBeenCalledTimes(1);
  });

  it.each([
    [""],
    [`?id=${DOC}&list=1`],
    ["?file=1"],
    ["?list=1&file=1"],
    ["?id=not-a-uuid"],
    ["?list=2"],
  ])("answers 422 for %s", async (query) => {
    expect((await get(query)).status).toBe(422);
    expect(injected.reviews.queryForAgent).not.toHaveBeenCalled();
    expect(injected.agentDocuments.list).not.toHaveBeenCalled();
  });

  it("maps wrong-scope and size errors", async () => {
    injected.reviews.queryForAgent.mockRejectedValueOnce(new ShareLinkNotFoundError());
    expect((await get(`?id=${DOC}`)).status).toBe(404);
    injected.reviews.queryForAgent.mockRejectedValueOnce(new ContextTooLargeError("too large"));
    expect((await get(`?id=${DOC}`)).status).toBe(413);
    injected.agentDocuments.list.mockRejectedValueOnce(new WorkspaceNotFoundError());
    expect((await get("?list=1")).status).toBe(404);
  });

  it("answers 401 without a token", async () => {
    expect((await get("?list=1", null)).status).toBe(401);
  });
});

describe("the other methods and the token", () => {
  it.each(["HEAD", "OPTIONS", "PUT", "DELETE"] as const)("answers 405 to %s", async (method) => {
    const response = await route[method]();
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, POST, PATCH");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("never echoes or logs the token, even on an unexpected failure", async () => {
    injected.agentDocuments.create.mockRejectedValueOnce(new Error(`boom ${TOKEN}`));
    const response = await post({ filename: "a.md", markdown: "x" });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(TOKEN);
    expect(logged.join("\n")).not.toContain(TOKEN);
  });
});
