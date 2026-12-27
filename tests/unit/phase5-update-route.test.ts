import { describe, expect, it, vi } from "vitest";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { DocumentArchivedError, SourceArchivedError } from "@/modules/knowledge/domain/errors";
import type { applicationServices as ApplicationServicesFn } from "@/server/composition";

vi.mock("@/server/composition", () => ({ applicationServices: vi.fn() }));

import { applicationServices } from "@/server/composition";
import { PATCH } from "@/app/api/documents/[documentId]/route";

type Services = ReturnType<typeof ApplicationServicesFn>;

const caller = callerFromIdentity({ id: "0199f500-0000-7000-8000-0000000005b1", emp_id: "P5-R", name: "R", org_code: "HRSD" });
const DOCUMENT_ID = "0199f500-0000-7000-8000-0000000005b2";

type CreateRevisionFn = (caller: unknown, input: unknown) => Promise<{ revisionId: string; revisionNo: number; changed: boolean }>;

function createRevisionMock(result: { revisionId: string; revisionNo: number; changed: boolean }) {
  return vi.fn<CreateRevisionFn>(async () => result);
}

function request(body: unknown): Request {
  return new Request("http://127.0.0.1/api/documents/x", { method: "PATCH", body: JSON.stringify(body) });
}

function fakeServices(createRevision: ReturnType<typeof createRevisionMock>, metadata: Record<string, unknown> = { keep: "me" }, markdown = ""): Services {
  return {
    establishTrustedCaller: vi.fn(async () => ({ caller })),
    queries: { getCurrentRevision: vi.fn(async () => ({ id: "rev-1", metadata, markdown })) },
    hub: { createRevision },
  } as unknown as Services;
}

const context = { params: Promise.resolve({ documentId: DOCUMENT_ID }) };

describe("PATCH /api/documents/[documentId] (spec §6.1, §6.3)", () => {
  it("passes the caller's title and markdown through to createRevision", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision));

    const response = await PATCH(request({ title: "T", markdown: "M", expectedCurrentRevisionId: "rev-1" }), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revisionId: "rev-2", revisionNo: 2, changed: true });
    expect(createRevision).toHaveBeenCalledWith(caller, expect.objectContaining({
      documentId: DOCUMENT_ID, expectedCurrentRevisionId: "rev-1", title: "T", markdown: "M",
    }));
  });

  it("preserves the existing metadata instead of clearing it", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision, { owner: "hr", title: "Original" }));

    await PATCH(request({ title: "T", markdown: "M", expectedCurrentRevisionId: "rev-1" }), context);

    expect(createRevision.mock.calls[0]![1]).toMatchObject({ metadata: { owner: "hr", title: "Original" } });
  });

  it("renames the metadata title without changing other metadata when explicitly requested", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision, { title: "Old title", owner: "hr" }));
    const response = await PATCH(request({ title: "New title", markdown: "Body", expectedCurrentRevisionId: "rev-1", updateMetadataTitle: true }), context);
    expect(response.status).toBe(200);
    expect(createRevision.mock.calls[0]![1]).toMatchObject({ title: "New title", metadata: { title: "New title", owner: "hr" } });
  });

  it("does not add a metadata title when none existed", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision, { owner: "hr" }));
    await PATCH(request({ title: "New title", markdown: "Body", expectedCurrentRevisionId: "rev-1", updateMetadataTitle: true }), context);
    expect(createRevision.mock.calls[0]![1]).toMatchObject({ metadata: { owner: "hr" } });
  });

  it("saves heading aliases with the revision and returns them for in-page navigation", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision, { owner: "hr" }, "# Start"));
    const response = await PATCH(request({ title: "T", markdown: "# Finish", expectedCurrentRevisionId: "rev-1" }), context);
    expect(await response.json()).toMatchObject({ headingAliases: [["start", "finish"]] });
    expect(createRevision.mock.calls[0]![1]).toMatchObject({ metadata: { owner: "hr", khHeadingAliasesV1: [["start", "finish"]] } });
  });

  it("rejects a body missing expectedCurrentRevisionId with 400", async () => {
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true })));
    const response = await PATCH(request({ title: "T", markdown: "M" }), context);
    expect(response.status).toBe(400);
  });

  it("returns 200 with changed: false verbatim on a no-op save", async () => {
    // A no-op save echoes the CURRENT revision rather than inventing a new one:
    // the content is unchanged, so no new revision was created. This is a
    // success, not an error, and must not be special-cased into a failure.
    const createRevision = createRevisionMock({ revisionId: "rev-1", revisionNo: 1, changed: false });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision));

    const response = await PATCH(request({ title: "T", markdown: "M", expectedCurrentRevisionId: "rev-1" }), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revisionId: "rev-1", revisionNo: 1, changed: false });
  });

  // Spec §7.2: an archived source/document write must be 409, not 404. The metadata
  // carry-forward read must therefore include archived, leaving the authoritative
  // lifecycle refusal to createRevision. This is the exact call that regressed.
  it("reads the current revision with includeArchived so lifecycle stays with createRevision", async () => {
    const getCurrentRevision = vi.fn(async () => ({ id: "rev-1", metadata: {} }));
    vi.mocked(applicationServices).mockReturnValue({
      establishTrustedCaller: vi.fn(async () => ({ caller })),
      queries: { getCurrentRevision },
      hub: { createRevision: createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true }) },
    } as unknown as Services);

    await PATCH(request({ title: "T", markdown: "M", expectedCurrentRevisionId: "rev-1" }), context);

    expect(getCurrentRevision).toHaveBeenCalledWith(caller, DOCUMENT_ID, { includeArchived: true });
  });

  it("maps an archived source to 409, not the 404 the metadata read would have short-circuited to", async () => {
    const createRevision = vi.fn<CreateRevisionFn>(async () => { throw new SourceArchivedError(); });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision));

    const response = await PATCH(request({ title: "T", markdown: "M", expectedCurrentRevisionId: "rev-1" }), context);

    expect(response.status).toBe(409);
  });

  it("maps an archived document to 409", async () => {
    const createRevision = vi.fn<CreateRevisionFn>(async () => { throw new DocumentArchivedError(); });
    vi.mocked(applicationServices).mockReturnValue(fakeServices(createRevision));

    const response = await PATCH(request({ title: "T", markdown: "M", expectedCurrentRevisionId: "rev-1" }), context);

    expect(response.status).toBe(409);
  });
});

describe("PATCH /api/documents/[documentId] with a file (import into a new note)", () => {
  const file = { filename: "n.md", markdown: "---\ntitle: F\n---\nBody", expectedCurrentRevisionId: "rev-1" };
  type Revision = { id: string; title?: string; markdown: string; metadata: Record<string, unknown> };

  function services(createRevision: unknown, ...revisions: Revision[]): Services {
    const getCurrentRevision = vi.fn<() => Promise<Revision>>(async () => revisions.at(-1)!);
    for (const revision of revisions) getCurrentRevision.mockResolvedValueOnce(revision);
    return { establishTrustedCaller: vi.fn(async () => ({ caller })), queries: { getCurrentRevision }, hub: { createRevision } } as unknown as Services;
  }

  it("fills an empty revision, its other properties kept and its heading aliases dropped", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(services(createRevision, { id: "rev-1", markdown: "", metadata: { keep: "me", khHeadingAliasesV1: [] } }));

    const response = await PATCH(request(file), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revisionId: "rev-2", title: "F", markdown: "Body", metadata: { keep: "me", title: "F" } });
    expect(createRevision.mock.calls[0]![1]).toEqual({
      documentId: DOCUMENT_ID, expectedCurrentRevisionId: "rev-1", title: "F", markdown: "Body", metadata: { keep: "me", title: "F" },
    });
  });

  it("keeps a title property in step with the title, when the file brings none", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(services(createRevision, { id: "rev-1", markdown: "", metadata: { title: "Old", tags: ["hr"] } }));

    await PATCH(request({ ...file, markdown: "---\ntags: [it]\n---\nBody", title: "New" }), context);

    expect(createRevision.mock.calls[0]![1]).toMatchObject({ title: "New", metadata: { title: "New", tags: ["it"] } });
  });

  it("answers with what was stored, which a source's own rules may have changed", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(services(createRevision,
      { id: "rev-1", markdown: "", metadata: {} },
      { id: "rev-2", title: "Stored", markdown: "Stored body", metadata: { title: "Stored" } }));

    const response = await PATCH(request(file), context);

    expect(await response.json()).toEqual({ revisionId: "rev-2", revisionNo: 2, changed: true, title: "Stored", markdown: "Stored body", metadata: { title: "Stored" } });
  });

  it("refuses to import over text", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-2", revisionNo: 2, changed: true });
    vi.mocked(applicationServices).mockReturnValue(services(createRevision, { id: "rev-1", markdown: "Mine", metadata: {} }));

    const response = await PATCH(request(file), context);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { message: "This document already has content. Create a new document to import the file." } });
    expect(createRevision).not.toHaveBeenCalled();
  });

  // A lost answer: the file was saved, and the person imports it again from the page that never heard.
  it("leaves a stale expected revision to createRevision, whose no-op answers a repeated import", async () => {
    const createRevision = createRevisionMock({ revisionId: "rev-9", revisionNo: 9, changed: false });
    vi.mocked(applicationServices).mockReturnValue(services(createRevision, { id: "rev-9", title: "F", markdown: "Body", metadata: { title: "F" } }));

    const response = await PATCH(request(file), context);

    expect(response.status).toBe(200);
    expect(createRevision).toHaveBeenCalledOnce();
  });
});
