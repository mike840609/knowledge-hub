/** What no title can hold and nobody can see to take out: a control character, or half of an emoji cut in two. */
const UNSTORABLE = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f]|\p{Surrogate}/gu;
const LINE_BREAKS = /[\n\v\f\r\u0085\u2028\u2029]+/u;

/**
 * A title is one line of text (operation gaps design, part 3). A line break, however many and whatever blanks stand
 * around them, is read as one space: it comes with a title pasted from elsewhere, or a wrapped one in frontmatter.
 */
export function oneLineTitle(raw: string): string {
  // Cut at the breaks, then trimmed: one pattern for a break and its blanks goes over a long run of blanks once for each.
  const lines = raw.replace(UNSTORABLE, "").split(LINE_BREAKS);
  const last = lines.length - 1;
  return lines
    .map((line, index) => (index > 0 ? line.trimStart() : line)).map((line, index) => (index < last ? line.trimEnd() : line))
    .filter((line, index) => line !== "" || index === 0 || index === last)
    .join(" ");
}

/** What a title field now holds, put right as it is typed or pasted. The caret stays after the same words. */
export function readTitleField(field: HTMLInputElement | HTMLTextAreaElement): string {
  const title = oneLineTitle(field.value);
  if (title === field.value) return title;
  const caret = Math.min(oneLineTitle(field.value.slice(0, field.selectionStart ?? field.value.length)).length, title.length);
  field.value = title;
  field.setSelectionRange(caret, caret);
  return title;
}
