"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GovernanceError, governanceFailure, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { MAX_MARKDOWN_BYTES, formatBytes } from "@/lib/markdown-limits";
import { isRecoveryFilename } from "@/lib/recovered-title";

export type MarkdownFile = { filename: string; markdown: string };

/** Only a note nobody has written in: an import fills it, and never replaces a word. */
export function canImportInto({ title, markdown }: { title: string; markdown: string }): boolean {
  return !markdown && (!title.trim() || title.trim() === "Untitled");
}

/** Offered in an empty note, to bring in a file instead of writing. The note's editor does the saving. */
export function ImportMarkdown({ onImport }: { onImport: (file: MarkdownFile) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GovernanceFailure | null>(null);

  async function read(file: File) {
    // A recovery file also carries its properties and a title marker; the server measures its text alone.
    if (file.size > MAX_MARKDOWN_BYTES && !isRecoveryFilename(file.name)) {
      setError({ code: "TOO_LARGE", message: `This file is too large (${formatBytes(file.size)}). The limit is ${formatBytes(MAX_MARKDOWN_BYTES)}.` });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let markdown: string;
      try {
        markdown = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        setError({ code: "INVALID_ENCODING", message: "This file is not valid UTF-8 text and cannot be imported." });
        return;
      }
      await onImport({ filename: file.name, markdown });
    } catch (failure) {
      setError(governanceFailure(failure));
    } finally {
      setBusy(false);
    }
  }

  return <div className="my-2">
    <div className="flex flex-wrap items-center gap-2">
      {/* The button takes focus; the file input is only the picker it opens. While a file is on its way the
          button is only marked busy: disabling it would drop focus to the page, where a refusal needs it. */}
      <Button type="button" variant="secondary" size="sm" aria-disabled={busy} onClick={() => { if (!busy) input.current?.click(); }}>
        <Upload size={14} aria-hidden="true" />{busy ? "Importing…" : "Import Markdown file"}
      </Button>
      <span className="text-caption text-kh-text-muted">.md, .markdown</span>
      <span className="sr-only" aria-live="polite">{busy ? "Importing…" : ""}</span>
    </div>
    <input ref={input} type="file" accept=".md,.markdown" hidden tabIndex={-1} aria-hidden="true" disabled={busy}
      onChange={event => {
        const file = event.target.files?.[0];
        // Cleared, so choosing the same file again is a change.
        event.target.value = "";
        if (file) void read(file);
      }} />
    <GovernanceError error={error} />
  </div>;
}
