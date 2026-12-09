import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/**
 * The editable document page, read rather than written: an external link says it leaves, as the
 * reader's does; the Markdown toggle sits with the page's actions instead of on a row of its own
 * above the title; and a diagram's Edit code shows when it is wanted, not under every diagram.
 * Sorted last for the reason zz-reading-code.spec.ts gives.
 */

const MARKDOWN = [
  "# Chrome probe", "",
  "See [the site](https://example.com/page) and [[Chrome probe]] and [a doc](./other.md).", "",
  "```ts", "const a = 1;", "```", "",
  "After.",
].join("\n");

async function open(page: Page, markdown = MARKDOWN) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const workspaceId = await mySpace(page);
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Chrome ${Date.now().toString(36)}`, markdown } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = (await created.json()) as { sourceId: string; documentId: string };
  await page.goto(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}`);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable({ timeout: 15_000 });
}

/** The mask an anchor's ::after paints, or "none". */
const afterMask = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => {
  const style = getComputedStyle(element, "::after");
  return style.content === "none" ? "none" : style.maskImage || style.webkitMaskImage;
});

test("an external link in the editor is marked as one, and only an external link", async ({ page }) => {
  await open(page);
  const editor = '[role="textbox"][aria-label="Content"]';
  expect(await afterMask(page, `${editor} a[href="https://example.com/page"]`)).toContain("external-link.svg");
  expect(await afterMask(page, `${editor} a[href="./other.md"]`)).toBe("none");
  // The mark is drawn, not written: the link's text is still only its text.
  await expect(page.locator(`${editor} a[href="https://example.com/page"]`)).toHaveText("the site");
});

test("the Markdown toggle is one of the page's actions, and the title is not pushed down for it", async ({ page }) => {
  await open(page);
  const toggle = page.getByRole("button", { name: "Markdown source", exact: true });
  await expect(toggle).toBeVisible();
  // Beside Share, in the pinned line, not in the article.
  expect(await toggle.evaluate((element) => element.closest("article") === null)).toBe(true);
  const share = page.getByRole("button", { name: "Share link…" });
  const [a, b] = await Promise.all([toggle.boundingBox(), share.boundingBox()]);
  expect(Math.abs(a!.y + a!.height / 2 - (b!.y + b!.height / 2))).toBeLessThan(4);
  // Still a toggle, and still pinned after scrolling.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Markdown", { exact: true })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  // The title is the article's first line.
  const [title, editor] = await Promise.all([
    page.locator('[role="textbox"][aria-label="Content"] h1').boundingBox(),
    page.getByRole("textbox", { name: "Content", exact: true }).boundingBox(),
  ]);
  expect(title!.y - editor!.y).toBeLessThan(8);
});

test("a diagram's Edit code shows on hover and on keyboard focus, and Done stays while its code is being edited", async ({ page }) => {
  // Only a diagram has Edit code: every other block is its code (live code block spec, decisions 1, 5).
  await open(page, "# Diagram probe\n\n```mermaid\nflowchart LR\nA --> B\n```\n\nAfter.");
  const edit = page.getByRole("button", { name: "Edit code", exact: true });
  const opacity = () => edit.evaluate((element) => getComputedStyle(element).opacity);
  await page.mouse.move(5, 5);
  await expect.poll(opacity).toBe("0");
  await page.locator("[data-inline-code-preview]").first().hover();
  await expect.poll(opacity).toBe("1");
  await page.mouse.move(5, 5);
  await expect.poll(opacity).toBe("0");
  await edit.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(edit).toBeFocused();
  await expect.poll(opacity).toBe("1");
  await page.keyboard.press("Enter");
  const done = page.getByRole("button", { name: "Done editing code", exact: true });
  await page.mouse.move(5, 5);
  await expect.poll(() => done.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
});

test("a code block in the editor sits where the reader's does: one box, and the reader's height", async ({ page }) => {
  await open(page);
  // The editor's block is its own code, and its corner holds the language and Copy where the reader's does.
  const editing = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editing.locator("pre:not([hidden])")).toHaveCount(1);
  await expect(editing.getByRole("button", { name: "Copy code" })).toBeVisible();
  // Where the block and the paragraph after it sit, from the top of the document's first heading. The reader's box
  // is its `[data-code-block]`; the editor's is the code's own `pre`.
  const layout = (root: string) => page.evaluate((selector) => {
    const scope = document.querySelector(selector)!;
    const top = scope.querySelector("h1")!.getBoundingClientRect().top;
    const block = scope.querySelector("[data-code-block]") ?? scope.querySelector("pre:not([hidden])")!;
    const box = block.getBoundingClientRect();
    const code = getComputedStyle(block.querySelector("code")!);
    const after = Array.from(scope.querySelectorAll("p")).find((p) => p.textContent === "After.")!.getBoundingClientRect();
    // An inline-code chip's padding on a block's <code> indents only its first line.
    return { block: Math.round(box.top - top), height: Math.round(box.height), after: Math.round(after.top - top), codePadding: code.paddingLeft };
  }, root);
  const editor = await layout('[role="textbox"][aria-label="Content"]');

  await page.goto(`${page.url()}?revision=1`);
  await expect(page.locator("article [data-code-block]")).toBeVisible();
  // The corner takes no room of its own: the editor's page is the reader's page.
  expect(editor).toEqual(await layout("article"));
  expect(editor.codePadding).toBe("0px");
});

test("scrolling back to the top leaves no toolbar overlay over document text", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const workspaceId = await mySpace(page);
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: "Header spacing", markdown: "# Header spacing\n\n" + "A paragraph.\n\n".repeat(60) } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = await created.json();
  await page.goto(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}?revision=1`);
  const pane = page.getByRole("region", { name: "Document content", exact: true });
  const notice = pane.getByText("Read only · revision snapshot", { exact: true });
  await expect(notice).toBeVisible();
  const toolbar = pane.locator("header").locator("xpath=preceding-sibling::div[1]");
  await pane.press("PageDown");
  await expect(toolbar).toHaveAttribute("data-pinned", "true");
  await page.screenshot({ path: testInfo.outputPath("header-scrolled.png") });
  expect(await toolbar.evaluate(element => getComputedStyle(element, "::after").content)).toBe("none");
  for (let attempt = 0; attempt < 3; attempt++) {
    await pane.evaluate(element => { element.scrollTop = 900; });
    await expect(toolbar).toHaveAttribute("data-pinned", "true");
    await pane.evaluate(element => { element.scrollTop = 0; });
    await expect(toolbar).not.toHaveAttribute("data-pinned", "true");
    await expect(notice).toBeVisible();
    const [bar, text] = await Promise.all([toolbar.boundingBox(), notice.boundingBox()]);
    expect(text!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
    expect(await toolbar.evaluate(element => getComputedStyle(element, "::after").content)).toBe("none");
  }
  await page.screenshot({ path: testInfo.outputPath("header-top.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(notice).toBeVisible();
});
