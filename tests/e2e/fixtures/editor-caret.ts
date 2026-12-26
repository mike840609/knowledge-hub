import { expect, type Locator } from "@playwright/test";

/** Wait for the browser's caret and give ProseMirror a turn to consume selectionchange.
 * A key such as End may already be at its destination and fire no new event. */
export async function expectCaret(block: Locator, offset?: number) {
  await expect.poll(() => block.evaluate(async (element, expected) => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const selection = window.getSelection();
    if (!selection?.isCollapsed || !selection.focusNode || !element.contains(selection.focusNode)) return false;
    if (expected === undefined) return true;
    const range = document.createRange();
    range.selectNodeContents(element);
    range.setEnd(selection.focusNode, selection.focusOffset);
    return range.toString().length === expected;
  }, offset)).toBe(true);
}
