import { expect, type Locator } from "./test";

/** Some engines deliver only keydown, without a corresponding contextmenu. */
export async function pressMenuKey(target: Locator) {
  await target.focus();
  const handled = await target.evaluate(element => !element.dispatchEvent(new KeyboardEvent("keydown", {
    key: "ContextMenu", code: "ContextMenu", bubbles: true, cancelable: true,
  })));
  expect(handled).toBe(true);
}

/** Browser chrome isn't in the page. Check that the trusted event reached the exact target unclaimed. */
export async function expectBrowserMenu(target: Locator, position?: { x: number; y: number }) {
  const event = await target.evaluateHandle(element => {
    const result: { event?: Event } = {};
    element.addEventListener("contextmenu", e => { result.event = e; }, { capture: true, once: true });
    return result;
  });
  try {
    await target.click({ button: "right", position });
    expect(await event.evaluate(({ event }) => event?.isTrusted && !event.defaultPrevented)).toBe(true);
    await expect(target.page().getByRole("menu")).toHaveCount(0);
  } finally {
    await event.dispose();
  }
}
