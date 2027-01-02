import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendImage } from "@/components/knowledge/image-upload/send-image";

const ASSET = "/api/assets/0199f000-0000-7000-8000-000000000011";
class FakeRequest {
  static last: FakeRequest;
  upload: { onprogress?: (event: object) => void; onload?: () => void } = {};
  onload?: () => void;
  onerror?: () => void;
  status = 0;
  response: unknown = null;
  responseType = "";
  open = vi.fn();
  send = vi.fn();
  abort = vi.fn();
  constructor() { FakeRequest.last = this; }
  answer(status: number, response: unknown) { this.status = status; this.response = response; this.onload?.(); }
}
const access = vi.fn();
const events = ["kh:workspace-access-check", "kh:workspace-access-refresh"];

beforeEach(() => {
  vi.stubGlobal("XMLHttpRequest", FakeRequest);
  vi.stubGlobal("window", new EventTarget());
  for (const event of events) window.addEventListener(event, access);
  access.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const image = new Blob(["bytes"], { type: "image/webp" });
const start = (onProgress = vi.fn(), signal = new AbortController().signal) => {
  const sent = sendImage("/api/workspaces/w/images?documentId=d", image, signal, onProgress);
  return { sent, onProgress, request: FakeRequest.last };
};

it("sends one file, tells how much has gone, and answers with the address of the stored image", async () => {
  const { sent, onProgress, request } = start();
  expect(request.open).toHaveBeenCalledWith("POST", "/api/workspaces/w/images?documentId=d");
  expect(request.send).toHaveBeenCalledWith(image);
  request.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
  request.upload.onprogress?.({ lengthComputable: false, loaded: 2, total: 0 });
  request.upload.onload?.();
  expect(onProgress.mock.calls).toEqual([[0.25], [1]]);
  request.answer(201, { id: "x", url: ASSET, width: 1, height: 1 });
  expect(await sent).toBe(ASSET);
  expect(access).not.toHaveBeenCalled();
});

it.each([
  [500, {}], [503, { error: { code: "DATABASE_BUSY" } }], [408, null], [429, null], [201, { url: "https://elsewhere.invalid/x.png" }], [201, null],
])("can be tried again after %i %j", async (status, body) => {
  const { sent, request } = start();
  request.answer(status, body);
  await expect(sent).rejects.toMatchObject({ retry: true, message: "Could not upload the image. Please try again." });
});

it("can be tried again when the connection breaks", async () => {
  const { sent, request } = start();
  request.onerror?.();
  await expect(sent).rejects.toMatchObject({ retry: true });
});

it("can be tried again after signing in", async () => {
  const { sent, request } = start();
  request.answer(401, { error: { code: "AUTH_REQUIRED" } });
  await expect(sent).rejects.toMatchObject({ retry: true, code: "AUTH_REQUIRED", forAll: true });
});

it.each([
  [401, true], [403, true], [404, true], [409, true], [413, false], [415, false], [408, false], [500, false], [503, false],
])("knows whether %i would meet the next image too", async (status, forAll) => {
  const { sent, request } = start();
  request.answer(status, {});
  await expect(sent).rejects.toMatchObject({ forAll });
});

it.each([
  [403, "REVIEW_ORIGIN_DENIED", "Check your access", true],
  [404, "NOT_FOUND", "Check your access", true],
  [409, "WORKSPACE_ARCHIVED", "This workspace is archived", true],
  [409, "DOCUMENT_ARCHIVED", "This page is archived", false],
  [409, "DOCUMENT_LOCKED", "This page is locked", false],
  [409, "SOURCE_MANAGED_READ_ONLY", "Check your access", false],
  [413, "IMAGE_TOO_LARGE", "4 MiB", false],
  [415, "INVALID_IMAGE", "PNG", false],
])("cannot be tried again after %i %s, and says why", async (status, code, reason, checksAccess) => {
  const { sent, request } = start();
  request.answer(status, { error: { code } });
  await expect(sent).rejects.toMatchObject({ retry: false, message: expect.stringContaining(reason) });
  expect(access).toHaveBeenCalledTimes(checksAccess ? 1 : 0);
});

it("stops the request when it is cancelled, and never starts a cancelled one", async () => {
  const controller = new AbortController();
  const { sent, request } = start(vi.fn(), controller.signal);
  controller.abort();
  await expect(sent).rejects.toBe(controller.signal.reason);
  expect(request.abort).toHaveBeenCalledOnce();
  const before = FakeRequest.last;
  await expect(sendImage("/x", image, controller.signal, vi.fn())).rejects.toBe(controller.signal.reason);
  expect(FakeRequest.last).toBe(before);
});
