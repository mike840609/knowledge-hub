/**
 * A title is one line of text (operation gaps design, part 3). A line break, however many and whatever blanks stand
 * around them, is read as one space: it comes with a title pasted from elsewhere, or a wrapped one in frontmatter.
 */
export function oneLineTitle(raw: string): string {
  return raw.replace(/[^\S\n\v\f\r\u2028\u2029]*[\n\v\f\r\u0085\u2028\u2029][\s\u0085]*/gu, " ");
}

const UNSTORABLE = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f]|\p{Surrogate}/gu;

/** Whether it holds what no title can: a control character, or half of a character outside the BMP (an emoji cut in two). */
export function unstorableTitle(title: string): boolean {
  return title.search(UNSTORABLE) !== -1;
}

/**
 * What a title field now holds, put right as it is typed or pasted, so no save is refused for it. The caret stays after
 * the same words.
 */
export function readTitleField(field: HTMLInputElement | HTMLTextAreaElement): string {
  const clean = (text: string) => oneLineTitle(text.replace(UNSTORABLE, ""));
  const title = clean(field.value);
  if (title === field.value) return title;
  const caret = Math.min(clean(field.value.slice(0, field.selectionStart ?? field.value.length)).length, title.length);
  field.value = title;
  field.setSelectionRange(caret, caret);
  return title;
}
