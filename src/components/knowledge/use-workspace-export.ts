"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { downloadBlob } from "@/lib/download-markdown";

/** Handle failures here so a rejected ZIP leaves Home and its smaller export available. */
export function useWorkspaceExport(workspaceId: string) {
  const [exporting, setExporting] = useState(false);
  const toast = useToast();
  const endpoint = `/api/workspaces/${workspaceId}/export`;

  async function download(includeImages: boolean) {
    if (exporting) return;
    setExporting(true);
    try {
      const response = await fetch(includeImages ? endpoint : endpoint + "?images=omit", { cache: "no-store" });
      if (response.ok && response.headers.get("Content-Type")?.startsWith("application/zip")) {
        downloadBlob(await response.blob(), "my-space.zip");
        return;
      }
      const body = response.status === 400 ? await response.json().catch(() => null) : null;
      if (response.status === 413 || body?.error?.code === "VALIDATION_ERROR") {
        toast({
          tone: "danger",
          message: includeImages
            ? "The ZIP exceeds the download limit. In Home actions, choose Export without images or download individual notes."
            : "This ZIP still exceeds the download limit. Download individual notes from their document menus.",
        });
        return;
      }
      throw new Error("Export failed");
    } catch {
      toast({ tone: "danger", message: "Could not download the ZIP. Try again or download individual notes." });
    } finally {
      setExporting(false);
    }
  }

  return { exporting, download };
}
