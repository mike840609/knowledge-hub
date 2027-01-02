import { Popover } from "@base-ui-components/react/popover";
import { Check, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { imageCaption } from "@/shared/markdown/image-layout";

export function ImageCaptionPanel({ element, initial, stale, onSave, onCancel }: {
  element: HTMLImageElement;
  initial: string;
  stale: boolean;
  onSave: (caption: string) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Preserve the input and its last position if a new revision removes the image.
  const [anchor] = useState(() => {
    let rect = element.getBoundingClientRect();
    return {
      contextElement: element,
      getBoundingClientRect() {
        if (element.isConnected) rect = element.getBoundingClientRect();
        // When both ends are offscreen, use the bottom of the visible part.
        const bottom = Math.min(rect.bottom, innerHeight - 72);
        return new DOMRect(rect.x, Math.max(0, bottom), rect.width, 0);
      },
    };
  });
  function save() {
    if (!stale && input.current) onSave(imageCaption(input.current.value));
  }

  return <Popover.Root open modal="trap-focus" onOpenChange={(open, { reason }) => {
    if (open) return;
    if (reason === "escape-key") onCancel();
    else if (reason === "outside-press") save();
  }}>
    <Popover.Portal>
      <Popover.Positioner anchor={anchor} positionMethod="fixed" side="bottom" sideOffset={4} collisionPadding={8} className="z-[80]">
        <Popover.Popup initialFocus={input} finalFocus={false}
          className="w-[clamp(min(18rem,calc(100vw-1rem)),var(--anchor-width),min(36rem,calc(100vw-1rem)))] rounded-lg border border-kh-border bg-kh-bg-raised p-1 text-kh-text shadow-popover outline-none">
          <Popover.Title className="sr-only">Image caption</Popover.Title>
          <form className="flex items-center gap-1" onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            save();
          }}>
            <Input ref={input} aria-label="Image caption" defaultValue={initial} className="min-w-0 flex-1" placeholder="Write a caption…" />
            <Tooltip label="Save caption">
              <Button icon variant="ghost" type="submit" disabled={stale} aria-label="Save caption"><Check size={16} aria-hidden="true" /></Button>
            </Tooltip>
            <Tooltip label="Cancel">
              <Button icon variant="ghost" type="button" onClick={onCancel} aria-label="Cancel"><X size={16} aria-hidden="true" /></Button>
            </Tooltip>
          </form>
          {stale && <p role="alert" className="p-2 text-body-sm text-kh-danger">The document changed. Copy your caption, then reopen the image to edit it.</p>}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
