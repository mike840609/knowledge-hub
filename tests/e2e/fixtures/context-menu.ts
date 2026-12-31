import { expect, type Locator } from "./test";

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
