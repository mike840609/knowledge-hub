"use client";

import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { governanceFailure, governanceRequest } from "@/components/workspaces/governance-error";
import { DEBOUNCE_MS } from "./mention-autocomplete";

export type Recipient = { id: string; name: string; nameEn: string | null; empId: string; orgCode: string };

const optionText = (person: Recipient) => [person.name, person.empId, person.nameEn].filter(Boolean).join(" · ");

/** Prefer below the field. If the list would be clipped, use the roomier side and scroll within it. */
function fitList(list: HTMLElement): boolean {
  const field = list.parentElement!.getBoundingClientRect();
  const viewport = window.visualViewport;
  let top = viewport?.offsetTop ?? 0;
  let bottom = top + (viewport?.height ?? window.innerHeight);
  for (let node = list.parentElement!.parentElement; node; node = node.parentElement) {
    if (!/auto|scroll|hidden/.test(getComputedStyle(node).overflowY)) continue;
    const box = node.getBoundingClientRect();
    top = Math.max(top, box.top + node.clientTop);
    bottom = Math.min(bottom, box.top + node.clientTop + node.clientHeight);
  }
  // Restore the normal CSS limit before measuring. The gap is mt-1 or mb-1.
  list.style.maxHeight = "";
  const height = list.offsetHeight;
  const above = field.top - top - 4;
  const below = bottom - field.bottom - 4;
  const opensAbove = below < height && above > below;
  const room = opensAbove ? above : below;
  if (room < height) list.style.maxHeight = `${Math.max(0, Math.floor(room))}px`;
  return opensAbove;
}

/** Keep the active match visible without scrolling the field or dialog out of view. */
function revealMatch(list: HTMLElement) {
  const option = list.querySelector<HTMLElement>('[aria-selected="true"]');
  if (!option) return;
  const bottom = option.offsetTop + option.offsetHeight;
  if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

/**
 * Search signed-in Hub users and collect them as chips. Focus stays in the field and the list is
 * pointed at with `aria-activedescendant`, the same shape as the `@` list. `exclude` names people
 * who are already in the place the chips will go, so they are never offered.
 */
export function RecipientPicker({
  value,
  onChange,
  disabled = false,
  exclude = [],
  id,
  label = "Search people by name or employee ID",
}: {
  value: Recipient[];
  onChange: (next: Recipient[]) => void;
  disabled?: boolean;
  exclude?: readonly string[];
  /** Lets a visible `<label htmlFor>` name the field; pass the same words as `label`. */
  id?: string;
  label?: string;
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ query: string; people: Recipient[] }>();
  const [failure, setFailure] = useState<string>();
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const [above, setAbove] = useState(false);
  const query = text.trim();

  useEffect(() => {
    if (query === "") return;
    let current = true;
    const timer = window.setTimeout(() => {
      governanceRequest<{ candidates: Recipient[] }>(`/api/share-recipients/candidates?query=${encodeURIComponent(query)}`)
        .then((result) => { if (current) { setFound({ query, people: result.candidates }); setFailure(undefined); setActive(0); } })
        .catch((error) => { if (current) { setFound(undefined); setFailure(governanceFailure(error).message); } });
    }, DEBOUNCE_MS);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query]);

  const taken = new Set([...value.map((person) => person.id), ...exclude]);
  const answered = query !== "" && found?.query === query;
  // The last answer stays in view while the next is on its way, so the list does not blink at each
  // keystroke. Until the new answer arrives it is dimmed and inert: no one is picked from a list that
  // does not answer what is typed now.
  const people = query !== "" && found ? found.people.filter((person) => !taken.has(person.id)) : [];
  const hint = query === "" || dismissed ? undefined : failure ?? (answered && people.length === 0 ? "No one found." : undefined);
  const open = people.length > 0 && !dismissed && failure === undefined;
  const listed = open && answered;
  const row = Math.min(active, people.length - 1);
  const optionId = (index: number) => `${listId}-option-${index}`;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const fit = (event?: Event) => {
      if (event?.target === list) return;
      setAbove(fitList(list));
      revealMatch(list);
    };
    fit();
    const viewport = window.visualViewport;
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, true);
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit, true);
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
    };
  }, [open, people.length]);

  useLayoutEffect(() => {
    if (listed && listRef.current) revealMatch(listRef.current);
  }, [listed, row]);

  function choose(person: Recipient) {
    if (taken.has(person.id)) return;
    onChange([...value, person]);
    setText("");
    setFound(undefined);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      // The picker sits inside the dialog's form: Enter picks, it never submits.
      event.preventDefault();
      if (listed) choose(people[row]);
    } else if (event.key === "Escape" && (open || hint)) {
      // The list's, not the dialog's.
      event.preventDefault(); event.stopPropagation();
      setDismissed(true);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && listed) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (Math.min(index, people.length - 1) + step + people.length) % people.length);
    }
  }

  return (
    <div className="space-y-2">
      {value.length > 0 ? (
        <ul aria-label="Selected people" className="flex flex-wrap gap-1">
          {value.map((person) => (
            <li key={person.id} className="inline-flex h-6 min-w-0 items-center gap-1 rounded-md border border-kh-border bg-kh-bg-selected pl-2 pr-1 text-body-sm text-kh-selected-text">
              <span className="truncate">{person.name}</span>
              <button
                type="button"
                aria-label={`Remove ${person.name}`}
                disabled={disabled}
                onClick={() => onChange(value.filter((item) => item.id !== person.id))}
                className="kh-focus-ring rounded-sm p-0.5 hover:bg-kh-highlight disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {/* The list and its hint float over what follows instead of pushing it down. */}
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={listed ? optionId(row) : undefined}
          autoComplete="off"
          placeholder="Name or employee ID"
          value={text}
          disabled={disabled}
          onChange={(event) => { setText(event.target.value); if (event.target.value.trim() === "") setFound(undefined); setDismissed(false); setFailure(undefined); }}
          onKeyDown={onKeyDown}
          // Options take the mouse without taking focus, so leaving the field means leaving the list.
          onBlur={() => setDismissed(true)}
        />
        {open ? (
          <ul ref={listRef} id={listId} role="listbox" aria-label="People matching your search" aria-busy={!answered} className={`kh-pop-in absolute inset-x-0 z-30 ${above ? "bottom-full mb-1" : "top-full mt-1"} max-h-[12rem] overflow-y-auto rounded-md border border-kh-border bg-kh-bg p-1 shadow-popover`}>
            {people.map((person, index) => (
              <li
                key={person.id}
                id={optionId(index)}
                role="option"
                aria-selected={listed && index === row}
                className={`flex cursor-default items-baseline gap-2 rounded-md px-2 py-1 text-body-sm ${listed && index === row ? "bg-kh-bg-selected text-kh-selected-text" : listed ? "" : "text-kh-text-muted"}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => { if (listed) choose(person); }}
              >
                <span className="min-w-0 flex-1 truncate">{optionText(person)}</span>
                {/* The org tells two people of one name apart. */}
                <span className="shrink-0 text-caption text-kh-text-muted">{person.orgCode}</span>
              </li>
            ))}
          </ul>
        ) : hint ? (
          <p className="kh-pop-in absolute inset-x-0 top-full z-30 mt-1 rounded-md border border-kh-border bg-kh-bg px-2 py-1 text-body-sm text-kh-text-muted shadow-popover">{hint}</p>
        ) : null}
      </div>
    </div>
  );
}
