import { requestWorkspaceAccessCheck } from "@/components/shell/use-workspace-authorization";
import { IMAGE_FORMAT_HINT, MAX_IMAGE_BYTES, imageAssetId, type NoteImage } from "@/lib/note-images";
import { prepareImageUpload } from "./prepare-image-upload";

export type UploadFile = { file: File; index: number };
export type ImageFailure = UploadFile & { message: string; chooseAnother: boolean };
export const uploadUnavailable = "Image upload is unavailable. Check your access to this document.";

/** Each file has its own failure boundary. Losing access ends the whole
 * batch, and cancelling a batch never inserts a partially uploaded subset. */
export async function uploadImageFiles(
  endpoint: string,
  files: UploadFile[],
  signal: AbortSignal,
  status: (value: string) => void,
) {
  const uploaded: { index: number; image: NoteImage }[] = [];
  const failed: ImageFailure[] = [];
  for (const [step, entry] of files.entries()) {
    if (signal.aborted) return null;
    const { file, index } = entry;
    const large = file.size > MAX_IMAGE_BYTES;
    const progress = files.length === 1 ? "image…" : "image " + (step + 1) + " of " + files.length + "…";
    status((large ? "Compressing " : "Uploading ") + progress);
    try {
      const body = await prepareImageUpload(file, signal);
      if (signal.aborted) return null;
      if (!body) {
        failed.push({ ...entry, message: (large ? "Could not compress this image. " : "") + IMAGE_FORMAT_HINT, chooseAnother: true });
        continue;
      }
      if (large) status("Uploading " + progress);
      const response = await fetch(endpoint, { method: "POST", body, signal });
      if (signal.aborted) return null;
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (signal.aborted) return null;
        requestWorkspaceAccessCheck(response.status, data?.error?.code);
        if ([401, 403, 404, 409].includes(response.status)) return null;
        if (response.status === 413 || response.status === 415) {
          failed.push({ ...entry, message: "Could not read this image. " + IMAGE_FORMAT_HINT, chooseAnother: true });
          continue;
        }
        throw new Error("Image upload failed");
      }
      const { url } = await response.json();
      if (typeof url !== "string" || !imageAssetId(url)) throw new Error("Invalid image URL");
      // Filenames can contain Markdown, including links and wikilinks.
      const alt = file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").trim().slice(0, 100) || "Image";
      uploaded.push({ index, image: { url, alt } });
    } catch {
      if (signal.aborted) return null;
      failed.push({ ...entry, message: "Could not upload the image. Please try again.", chooseAnother: false });
    }
  }
  return { uploaded, failed };
}
