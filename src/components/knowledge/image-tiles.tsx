"use client";

import { useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Timestamp } from "@/components/ui/timestamp";

export type OwnImageView = { id: string; description: string; uploadedAt: string };

/**
 * A person's own images to choose from. Each is a native checkbox named by what the image shows and when it was
 * uploaded. The grid is one Tab stop: there can be hundreds, so the arrow keys, Home and End go through them.
 */
export function ImageTiles<T extends OwnImageView>({ workspaceId, images, chosen, onToggle, list, mark, details, disabled }: {
  workspaceId: string;
  images: readonly T[];
  chosen: readonly string[];
  onToggle: (id: string) => void;
  /** For moving the focus to an image from outside. */
  list?: RefObject<HTMLUListElement | null>;
  /** A word or number in the corner of a chosen image, as the order in which it goes in. */
  mark?: (id: string) => ReactNode;
  /** More about an image, after its date. */
  details?: (image: T) => ReactNode;
  disabled?: boolean;
}) {
  const [current, setCurrent] = useState<string>();
  const stop = images.some(({ id }) => id === current) ? current : images[0]?.id;

  function move(event: KeyboardEvent<HTMLUListElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const tiles = Array.from(event.currentTarget.children) as HTMLElement[];
    const at = tiles.findIndex(tile => tile.contains(event.target as Node));
    if (at < 0) return;
    const columns = tiles.filter(tile => tile.offsetTop === tiles[0].offsetTop).length;
    const last = tiles.length - 1;
    const to = event.key === "ArrowRight" ? Math.min(at + 1, last)
      : event.key === "ArrowLeft" ? Math.max(at - 1, 0)
      // A shorter last row is still the row below.
      : event.key === "ArrowDown" ? (Math.floor(at / columns) < Math.floor(last / columns) ? Math.min(at + columns, last) : at)
      : event.key === "ArrowUp" ? (at >= columns ? at - columns : at)
      : event.key === "Home" ? 0
      : event.key === "End" ? last : undefined;
    if (to === undefined) return;
    event.preventDefault();
    focusTile(event.currentTarget, to);
  }

  return (
    <ul ref={list} onKeyDown={move} className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
      {images.map(image => {
        const checked = chosen.includes(image.id);
        return (
          <li key={image.id}>
            <label className="relative flex h-full cursor-pointer flex-col overflow-hidden rounded-md border border-kh-border bg-kh-bg text-body-sm hover:bg-kh-bg-hover has-[:checked]:border-kh-primary has-[:checked]:bg-kh-bg-selected has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kh-focus has-[:disabled]:cursor-default has-[:disabled]:opacity-50">
              <span className="flex h-28 items-center justify-center border-b border-kh-border bg-kh-bg-subtle p-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- A private, already small copy. The optimizer would ask for it without the reader's session. */}
                <img src={`/api/workspaces/${workspaceId}/images/${image.id}`} alt="" loading="lazy" decoding="async" draggable={false} className="max-h-full max-w-full object-contain" />
              </span>
              <span className="flex items-start gap-2 p-2">
                <input type="checkbox" className="mt-0.5 focus-visible:ring-0" checked={checked} disabled={disabled} tabIndex={image.id === stop ? 0 : -1}
                  onFocus={() => setCurrent(image.id)} onChange={() => onToggle(image.id)} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 break-words text-kh-text">{image.description}</span>{" "}
                  <span className="flex flex-wrap gap-x-2 text-caption text-kh-text-muted"><Timestamp value={image.uploadedAt} variant="date" />{" "}{details?.(image)}</span>
                </span>
              </span>
              {checked && mark && <span className="absolute right-2 top-2 rounded-sm bg-kh-primary px-1.5 text-caption font-medium tabular-nums text-kh-on-primary">{mark(image.id)}</span>}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function focusTile(list: HTMLUListElement | null, index: number) {
  list?.children[index]?.querySelector("input")?.focus();
}
