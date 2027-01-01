// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useImageUpload } from "@/components/knowledge/use-image-upload";
import type { MarkdownEditor } from "@/components/knowledge/editor/editor-core";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const toast = vi.hoisted(() => ({ current: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast.current }));

it("keeps retry targets across a new notification callback, then releases them on a document change", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const released = vi.fn();
  const editor = {
    prepareImageInsertion(_point, signal) {
      signal!.addEventListener("abort", released);
      return Object.assign(() => true, { valid: () => true });
    },
  } satisfies Pick<MarkdownEditor, "prepareImageInsertion">;
  function Note({ id }: { id: string }) {
    const upload = useImageUpload({
      workspaceId: "workspace", documentId: id, enabled: true, source: false,
      editor: { current: editor as MarkdownEditor }, textarea: { current: null }, onSourceChange: () => {},
    });
    return upload.feedback;
  }
  try {
    await act(async () => root.render(<Note id="first" />));
    const input = host.querySelector("input[type=file]")!;
    Object.defineProperty(input, "files", { value: [new File(["bad"], "Photo.gif", { type: "image/gif" })] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(host.textContent).toContain("Photo.gif");
    toast.current = vi.fn();
    await act(async () => root.render(<Note id="first" />));
    expect(released).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Photo.gif");
    await act(async () => root.render(<Note id="second" />));
    expect(released).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain("Photo.gif");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
