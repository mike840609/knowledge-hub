import { requestWorkspaceAccessCheck } from "@/components/shell/use-workspace-authorization";
import { IMAGE_FORMAT_HINT, imageAssetId } from "@/lib/note-images";
import { UploadFailure } from "./upload-queue";

const CLOSED: Record<string, string> = {
  DOCUMENT_LOCKED: "This page is locked. Unlock it and insert the image again.",
  DOCUMENT_ARCHIVED: "This page is archived. Restore it and insert the image again.",
  WORKSPACE_ARCHIVED: "This workspace is archived and read-only.",
};

function refusal(status: number, code?: string): UploadFailure {
  if (status === 401) return new UploadFailure("Your sign-in has expired. Sign in again in a new tab, then retry.", true, code, true);
  if (status === 413 || status === 415) return new UploadFailure("Could not read this image. " + IMAGE_FORMAT_HINT, false, code);
  if (status === 403 || status === 404 || status === 409) {
    return new UploadFailure(CLOSED[code ?? ""] ?? "Image upload is unavailable. Check your access to this document.", false, code, true);
  }
  return new UploadFailure("Could not upload the image. Please try again.", true, code);
}

/**
 * Sends one image and answers with its address. `fetch` cannot say how much of a body has gone, hence XMLHttpRequest.
 * `onProgress` gets a part of one; at 1 every byte has gone and the server is still working.
 */
export function sendImage(endpoint: string, image: Blob, signal: AbortSignal, onProgress: (sent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const request = new XMLHttpRequest();
    const cancel = () => {
      request.abort();
      reject(signal.reason);
    };
    signal.addEventListener("abort", cancel, { once: true });
    request.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    request.upload.onload = () => onProgress(1);
    request.onerror = () => reject(refusal(0));
    request.onload = () => {
      const { status, response } = request;
      if (status >= 200 && status < 300 && typeof response?.url === "string" && imageAssetId(response.url)) return resolve(response.url);
      const code = response?.error?.code;
      requestWorkspaceAccessCheck(status, code);
      reject(refusal(status, code));
    };
    request.open("POST", endpoint);
    request.responseType = "json";
    request.send(image);
  });
}
