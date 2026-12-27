import { Timestamp } from "@/components/ui/timestamp";
import { UNTITLED } from "@/lib/authored-title";
import type { UntitledDocument } from "@/lib/untitled-hint";

/** After the title of a row called "Untitled": its first words, or when it was edited if it has none. */
export function UntitledHint({ title, untitled }: { title: string; untitled?: UntitledDocument }) {
  // A rename reaches the row's title before it reaches this.
  if (!untitled || title !== UNTITLED) return null;
  return <span data-untitled-hint="" className="ml-1.5 text-caption font-normal text-kh-text-muted">
    {untitled.hint || <Timestamp value={untitled.editedAt} variant="short" label="Edited" />}
  </span>;
}

/** The same for a row's accessible name. */
export function untitledName(title: string, untitled?: UntitledDocument): string {
  return title === UNTITLED && untitled?.hint ? `${title}: ${untitled.hint}` : title;
}
