import { beforeEach, describe, expect, it, vi } from "vitest";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { RevisionConflictError } from "@/modules/knowledge/domain/errors";
import type { applicationServices as ApplicationServicesFn } from "@/server/composition";

vi.mock("@/server/composition", () => ({ applicationServices: vi.fn() }));

import { applicationServices } from "@/server/composition";
import { GET, POST } from "@/app/api/documents/[documentId]/title-links/route";

const caller = callerFromIdentity({ id: "0199f500-0000-7000-8000-0000000005b1", emp_id: "T-L", name: "T", org_code: "HRSD" });
const DOCUMENT_ID = "0199f500-0000-7000-8000-0000000005b2";
const look = vi.fn();
const update = vi.fn();
const at = (documentId = DOCUMENT_ID) => ({ params: Promise.resolve({ documentId }) });
const get = (query: string, documentId?: string) => GET(new Request(`http://hub.test/api/documents/x/title-links${query}`), at(documentId));
const post = (body: unknown, documentId?: string) => POST(new Request("http://hub.test/api/documents/x/title-links", { method: "POST", body: JSON.stringify(body) }), at(documentId));

beforeEach(() => {
  look.mockReset().mockResolvedValue({ total: 1 });
  update.mockReset().mockResolvedValue({ updated: [], skipped: [], next: null });
  vi.mocked(applicationServices).mockReturnValue({ establishTrustedCaller: async () => ({ caller }), titleLinks: { look, update } } as unknown as ReturnType<typeof ApplicationServicesFn>);
});

/** `/api/documents/:id/title-links` (rename updates links design, part 3). */
describe("asking which pages link by an old title", () => {
  it("asks for the trusted caller, with the title as it was", async () => {
    const response = await get(`?from=${encodeURIComponent("Old  plan & more")}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ total: 1 });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(look).toHaveBeenCalledWith(caller, DOCUMENT_ID, "Old  plan & more");
  });

  it.each(["", "?from=", "?from=%20", `?from=${"x".repeat(513)}`])("refuses %.20s", async (query) => {
    expect((await get(query)).status).toBe(400);
    expect(look).not.toHaveBeenCalled();
  });

  it("refuses an address that is not a document's", async () => {
    expect((await get("?from=Old", "nope")).status).toBe(400);
  });
});

describe("updating them", () => {
  it("passes on both titles and where to go on", async () => {
    expect((await post({ from: "Old", to: "New" })).status).toBe(200);
    expect(update).toHaveBeenLastCalledWith(caller, DOCUMENT_ID, { from: "Old", to: "New" });
    await post({ from: "Old", to: "New", after: DOCUMENT_ID });
    expect(update).toHaveBeenLastCalledWith(caller, DOCUMENT_ID, { from: "Old", to: "New", after: DOCUMENT_ID });
  });

  it.each([[null], [{ from: "Old" }], [{ from: "Old", to: "" }], [{ from: 1, to: "New" }], [{ from: "Old", to: "New", after: "x" }]])("refuses %j", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it("answers a page renamed again with a conflict", async () => {
    update.mockRejectedValue(new RevisionConflictError());
    const response = await post({ from: "Old", to: "New" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("REVISION_CONFLICT");
  });
});
