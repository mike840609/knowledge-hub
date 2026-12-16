"use client";

import { Dialog } from "@base-ui-components/react/dialog";
import { Maximize2, Minus, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import type { Drawing } from "./mermaid-queue";

/** Both surfaces use the same decoded image. The queue owns its lifetime. */
export function ExpandDiagram({ drawing }: { drawing: Drawing }) {
  const [zoom, setZoom] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  function resize(factor: number) {
    const box = viewport.current;
    if (!box) return;
    const fit = Math.min(box.clientWidth / drawing.width, box.clientHeight / drawing.height, 1);
    setZoom(value => Math.min(4, Math.max(Math.min(fit, 0.1), (value ?? fit) * factor)));
  }
  return (
    <Dialog.Root onOpenChange={open => { if (!open) setZoom(null); }}>
      <Dialog.Trigger className={buttonClasses({ variant: "ghost", size: "sm" }) + " relative col-start-1 row-start-2 self-start justify-self-end print:hidden"}>
        <Maximize2 className="size-4" aria-hidden="true" />Expand diagram
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses("z-[90]")} />
        <Dialog.Popup className={dialogPopupClasses("!z-[100] flex h-[94dvh] w-[96vw] flex-col")}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Dialog.Title className="text-title font-semibold">Diagram preview</Dialog.Title>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" onClick={() => setZoom(null)}>Fit</Button>
              <Button variant="ghost" icon size="sm" aria-label="Zoom out" disabled={zoom !== null && zoom <= 0.1}
                onClick={() => resize(0.8)}><Minus size={16} /></Button>
              <Button variant="ghost" size="sm" aria-label="Actual size" onClick={() => setZoom(1)}>
                {zoom === null ? "Actual size" : Math.round(zoom * 100) + "%"}
              </Button>
              <Button variant="ghost" icon size="sm" aria-label="Zoom in" disabled={zoom !== null && zoom >= 4}
                onClick={() => resize(1.25)}><Plus size={16} /></Button>
              <Dialog.Close aria-label="Close preview" className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}><X size={16} /></Dialog.Close>
            </div>
          </div>
          <Dialog.Description className="sr-only">Zoom or scroll to inspect the diagram. Press Escape to close.</Dialog.Description>
          <div ref={viewport} className="min-h-0 flex-1 overflow-auto rounded-md bg-kh-bg-subtle" tabIndex={0}>
            {/* eslint-disable-next-line @next/next/no-img-element -- keep the SVG in an image context */}
            <img src={drawing.url} alt={`Diagram (${drawing.type})`} className="mx-auto max-w-none"
              style={zoom === null ? { width: "100%", height: "100%", objectFit: "scale-down" } : { width: drawing.width * zoom, height: "auto" }} />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
