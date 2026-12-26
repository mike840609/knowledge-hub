"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FilterToggle } from "@/components/ui/filter-toggle";

/**
 * Active or archived Task results. A condition on the list, not a destination: under the Agents tabs a second tab
 * strip read as a second navigation (2026-12-24-page-merges-design.md §1). Each state keeps its own address, so
 * the toggle navigates; it shows the new state at once rather than waiting for the page. Give it a `key` of the
 * state it was rendered for, so a back or forward resets it.
 */
export function TaskArchivedToggle({ archived, activeHref, archivedHref }: { archived: boolean; activeHref: string; archivedHref: string }) {
  const router = useRouter();
  const [checked, setChecked] = useState(archived);
  return (
    <>
      <span className="[@media(scripting:none)]:hidden">
        <FilterToggle
          checked={checked}
          onChange={(event) => {
            setChecked(event.target.checked);
            router.push(event.target.checked ? archivedHref : activeHref);
          }}
        >
          Archived
        </FilterToggle>
      </span>
      <noscript>
        <a className="text-body-sm text-kh-link underline" href={archived ? activeHref : archivedHref}>
          {archived ? "Show active tasks" : "Show archived tasks"}
        </a>
      </noscript>
    </>
  );
}
