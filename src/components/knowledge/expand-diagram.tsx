"use client";

import { createPortal } from "react-dom";
import { Maximize2, Minus, Plus, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Drawing } from "./mermaid-queue";

/** Both surfaces use the same decoded image. The queue owns its lifetime. */
export function ExpandDiagram({ drawing }: { drawing: Drawing }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  function resize(factor: number) {
    const box = viewport.current;
    if (!box) return;
    const fit = Math.min(box.clientWidth / drawing.width, box.clientHeight / drawing.height, 1);
    setZoom(value => Math.min(4, Math.max(Math.min(fit, 0.1), (value ?? fit) * factor)));
  }
  return (
    <>
      <Button variant="ghost" size="sm" aria-label="Expand diagram" aria-haspopup="dialog"
        className="kh-diagram-expand relative col-start-1 row-start-2 self-start justify-self-end print:hidden"
        onClick={() => setOpen(true)}>
        <Maximize2 className="size-4" aria-hidden="true" /><span className="hidden sm:inline">Expand diagram</span>
      </Button>
      {/* Use the native top layer. Applying inert attributes to the editor's
          DOM would cause ProseMirror to replace the trigger during open. */}
      {open && createPortal(
        <dialog ref={dialog} aria-labelledby={title} onClose={() => { setOpen(false); setZoom(null); }}
          onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
          className="m-auto h-[94dvh] max-h-none w-[96vw] max-w-none rounded-xl border border-kh-border bg-kh-bg p-0 text-kh-text shadow-modal backdrop:bg-kh-overlay">
          <div className="flex h-full flex-col p-4 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id={title} className="text-title font-semibold">Diagram preview</h2>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => setZoom(null)}>Fit</Button>
                <Button variant="ghost" icon size="sm" aria-label="Zoom out" disabled={zoom !== null && zoom <= 0.1}
                  onClick={() => resize(0.8)}><Minus size={16} /></Button>
                <Button variant="ghost" size="sm" aria-label="Actual size" onClick={() => setZoom(1)}>
                  {zoom === null ? "Actual size" : Math.round(zoom * 100) + "%"}
                </Button>
                <Button variant="ghost" icon size="sm" aria-label="Zoom in" disabled={zoom !== null && zoom >= 4}
                  onClick={() => resize(1.25)}><Plus size={16} /></Button>
                <Button variant="ghost" icon size="sm" aria-label="Close preview" onClick={() => dialog.current?.close()}><X size={16} /></Button>
              </div>
            </div>
            <p className="sr-only">Zoom or scroll to inspect the diagram. Press Escape to close.</p>
            <div ref={viewport} className="min-h-0 flex-1 overflow-auto overscroll-contain rounded-md bg-kh-bg-subtle" tabIndex={0}>
              {/* eslint-disable-next-line @next/next/no-img-element -- keep the SVG in an image context */}
              <img src={drawing.url} alt={`Diagram (${drawing.type})`} className="mx-auto max-w-none"
                style={zoom === null ? { width: "100%", height: "100%", objectFit: "scale-down" } : { width: drawing.width * zoom, height: "auto" }} />
            </div>
          </div>
        </dialog>, document.body
      )}
    </>
  );
}
