/** What no title can hold and nobody can see to take out: a control character, or half of an emoji cut in two. */
const UNSTORABLE = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f]|\p{Surrogate}/gu;
const LINE_BREAKS = /[^\S\n\v\f\r\u2028\u2029]*[\n\v\f\r\u0085\u2028\u2029][\s\u0085]*/gu;

/**
 * A title is one line of text (operation gaps design, part 3). A line break, however many and whatever blanks stand
 * around them, is read as one space: it comes with a title pasted from elsewhere, or a wrapped one in frontmatter.
 */
export function oneLineTitle(raw: string): string {
  return raw.replace(UNSTORABLE, "").replace(LINE_BREAKS, " ");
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
