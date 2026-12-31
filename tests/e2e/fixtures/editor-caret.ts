import { expect, type Locator } from "@playwright/test";

/** Wait for the browser's caret and give ProseMirror a turn to consume selectionchange.
 * A key such as End may already be at its destination and fire no new event. */
export async function expectCaret(block: Locator, offset?: number) {
  await expect.poll(() => caretMatches(block, offset)).toBe(true);
}

/** ProseMirror's focus check can restore the click position before it reads
 * a programmatic selection. Retry only the placement, before any typing. */
export async function placeCaretAtEnd(block: Locator) {
  await block.click();
  await expect.poll(async () => {
    const end = await block.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return element.textContent.length;
    });
    return caretMatches(block, end);
  }).toBe(true);
}

function caretMatches(block: Locator, offset?: number) {
  return block.evaluate(async (element, expected) => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const selection = window.getSelection();
    if (!selection?.isCollapsed || !selection.focusNode || !element.contains(selection.focusNode)) return false;
    if (expected === undefined) return true;
    const range = document.createRange();
    range.selectNodeContents(element);
    range.setEnd(selection.focusNode, selection.focusOffset);
    return range.toString().length === expected;
  }, offset);
}
