"use client";

import { SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { buttonClasses } from "./button";
import { MenuContent, MenuRoot, MenuTrigger } from "./menu";

/**
 * How a list is arranged and what it includes: an order, archived items, documents without links.
 * What narrows the list to a subset is a `FilterToggle` or a `SelectMenu`, in the row itself.
 *
 * `changed` says that something in here differs from the default. A choice kept in a closed menu
 * must still show that it was made, so the button takes the selected look and says it in words.
 */
export function DisplayMenu({ changed, children }: { changed: boolean; children: ReactNode }) {
  return (
    <MenuRoot>
      <MenuTrigger className={buttonClasses({ variant: changed ? "soft" : "quiet" })}>
        <SlidersHorizontal size={14} aria-hidden="true" />
        <span>Display{changed ? <span className="sr-only">, changed</span> : null}</span>
      </MenuTrigger>
      <MenuContent align="end" className="w-56">{children}</MenuContent>
    </MenuRoot>
  );
}
