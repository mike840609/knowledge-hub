import { expect, test } from "./fixtures/test";
import { stageReadingFolder } from "./fixtures/folder-reading";

/** 2026-12-28-ui-review-second-round-design.md: what only a browser shows. */
async function personal(request: import("@playwright/test").APIRequestContext) {
  const nav = await (await request.get("/api/workspaces")).json();
  return nav.items.find((w: { type: string }) => w.type === "PERSONAL").id as string;
}

test("Search opens ready to type, and leaves the cursor alone once something is asked", async ({ page, request }) => {
  const ws = await personal(request);
  await page.goto(`/w/${ws}/search`);
  await expect(page.locator("#search-q")).toBeFocused();
  // Reached from inside the app, where no document is parsed for its autofocus.
  await page.goto(`/w/${ws}/home`);
  await page.waitForFunction(() => Boolean((window as { next?: { router?: unknown } }).next?.router));
  await page.evaluate((href) => (window as unknown as { next: { router: { push(to: string): void } } }).next.router.push(href), `/w/${ws}/search`);
  await expect(page.locator("#search-q")).toBeFocused();
  await page.goto(`/w/${ws}/search?q=guide`);
  await expect(page.locator("#search-q")).toBeVisible();
  await expect(page.locator("#search-q")).not.toBeFocused();
});

test("a first import is folded and read, and Mark all read clears what came after it", async ({ page, request }) => {
  const ws = await personal(request);
  const sourceName = `Second round ${Date.now()}`;
  const apply = async (fixture: string, sourceId?: string) => {
    const snapshot = await stageReadingFolder(request, { workspaceId: ws, sourceId, sourceName, fixture });
    const response = await request.post(`/api/source-imports/${snapshot}/apply`, { data: {} });
    expect(response.ok()).toBe(true);
    return (await response.json()) as { sourceId: string };
  };
  const { sourceId } = await apply("reading-flow-v1");
  await page.goto(`/w/${ws}/updates?source=${sourceId}`);
  const first = page.locator("details", { hasText: "First import" });
  await expect(first).not.toHaveAttribute("open");
  await first.locator("summary").click();
  await expect(first.getByRole("link", { name: /Team guide/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Unread/ })).toHaveCount(0);

  await apply("reading-flow-v2", sourceId);
  await page.goto(`/w/${ws}/updates`);
  await expect(page.getByRole("link", { name: /Updated team guide.*Unread/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Updated team guide/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Unread/ })).toHaveCount(0);
});
