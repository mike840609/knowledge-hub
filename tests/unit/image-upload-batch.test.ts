import { afterEach, expect, it, vi } from "vitest";
import { requestWorkspaceAccessCheck } from "@/components/shell/use-workspace-authorization";
import { uploadImageFiles } from "@/components/knowledge/image-upload-batch";

vi.mock("@/components/shell/use-workspace-authorization", () => ({ requestWorkspaceAccessCheck: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const url = "/api/assets/0199f000-0000-7000-8000-000000000011";
const files = [0, 1, 2].map(index => ({ index, file: new File(["test"], "Lake" + index + ".png", { type: "image/png" }) }));

it.each([401, 403, 404, 409])("stops after loss of access (%i), including when an earlier file succeeded", async status => {
  const send = vi.fn()
    .mockResolvedValueOnce(Response.json({ url }))
    .mockResolvedValueOnce(Response.json({ error: { code: "DOCUMENT_LOCKED" } }, { status }));
  vi.stubGlobal("fetch", send);
  const result = await uploadImageFiles("/images", files, new AbortController().signal, vi.fn());
  expect(send).toHaveBeenCalledTimes(2);
  expect(requestWorkspaceAccessCheck).toHaveBeenCalledWith(status, "DOCUMENT_LOCKED");
  expect(result).toBeNull();
});

it("continues after malformed responses and an unsupported file, numbering every attempt", async () => {
  const send = vi.fn()
    .mockResolvedValueOnce(Response.json({ url: "/s/share/assets/test" }))
    .mockResolvedValueOnce(new Response(null, { status: 415 }))
    .mockResolvedValueOnce(Response.json({ url }));
  vi.stubGlobal("fetch", send);
  const status = vi.fn();
  const result = await uploadImageFiles("/images", files, new AbortController().signal, status);
  expect(result?.uploaded).toEqual([{ index: 2, image: { url, alt: "Lake2" } }]);
  expect(result?.failed).toMatchObject([{ index: 0, chooseAnother: false }, { index: 1, chooseAnother: true }]);
  expect(status.mock.calls.flat()).toEqual(["Uploading image 1 of 3…", "Uploading image 2 of 3…", "Uploading image 3 of 3…"]);
});

it("skips a PDF between two photos without sending it or losing its retry slot", async () => {
  const send = vi.fn(async () => Response.json({ url }));
  vi.stubGlobal("fetch", send);
  const pdf = { index: 1, file: new File(["report"], "report.pdf", { type: "application/pdf" }) };
  const result = await uploadImageFiles("/images", [files[0], pdf, files[2]], new AbortController().signal, vi.fn());
  expect(send).toHaveBeenCalledTimes(2);
  expect(result?.uploaded.map(entry => entry.index)).toEqual([0, 2]);
  expect(result?.failed).toMatchObject([{ ...pdf, chooseAnother: true }]);
});

it("does not send another file after a cancellation", async () => {
  const controller = new AbortController();
  const send = vi.fn(async () => {
    controller.abort();
    return Response.json({ url });
  });
  vi.stubGlobal("fetch", send);
  expect(await uploadImageFiles("/images", files, controller.signal, vi.fn())).toBeNull();
  expect(send).toHaveBeenCalledOnce();
});
