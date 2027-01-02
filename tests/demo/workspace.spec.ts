import { expect, test, type Page } from "@playwright/test";
import { STORAGE_KEY } from "../../src/app/demo/workspace";
import { placeCaretAtEnd } from "../e2e/fixtures/editor-caret";

const blocks = (page: Page) => page.getByLabel("Content", { exact: true });
const source = (page: Page) => page.getByLabel("Markdown", { exact: true });

async function writeSource(page: Page, text: string) {
  const toggle = page.getByRole("button", { name: "Markdown", exact: true });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await source(page).fill(text);
}

async function edit(page: Page, body: string) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await writeSource(page, body);
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Explore demo" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Knowledge Hub" })).toBeVisible();
});

test("warns only while an editor has unsaved changes", async ({ page }) => {
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await warns()).toBe(false);
  await edit(page, "Unsaved text");
  expect(await warns()).toBe(true);
  await save(page);
  expect(await warns()).toBe(false);
  await edit(page, "Another draft");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  expect(await warns()).toBe(false);
});

test("a rejected Back navigation keeps the draft open", async ({ page }) => {
  await edit(page, "Keep this draft");
  // Dismissing the prompt cancels navigation, so there is no new page commit to await.
  const prompt = page.waitForEvent("dialog");
  await page.evaluate(() => history.back());
  const dialog = await prompt;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByLabel("Markdown", { exact: true })).toHaveValue("Keep this draft");
});

test("a later storage failure preserves the last save and warns outside the mobile drawer", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await edit(page, "Last saved version");
  await save(page);
  await page.evaluate((key) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage full", "QuotaExceededError");
      set.call(this, name, value);
    };
  }, STORAGE_KEY);
  await edit(page, "Latest version");
  await save(page);
  await expect(page.getByText("Latest version")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /reload/i })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Last saved version")).toBeVisible();
});

test("the demo resolves local notes without turning pasted app URLs into navigation", async ({ page }) => {
  await edit(page, "[[Launch plan]] [private](/api/documents/example) ![image](/api/documents/image)");
  await save(page);
  const main = page.getByRole("main");
  await expect(main.getByText("private", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "private" })).toHaveCount(0);
  await expect(main.locator("img")).toHaveCount(0);
  await main.getByRole("link", { name: "Launch plan", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Launch plan" })).toBeVisible();
});

test("expiry clears the session even during an edit", async ({ page }) => {
  await page.clock.install();
  await page.reload();
  await edit(page, "Draft at expiry");
  page.on("dialog", (dialog) => dialog.dismiss());
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test("saved notes survive refresh only in this tab and exit clears them", async ({ page, context }) => {
  await edit(page, "Private local edit");
  await save(page);
  await page.reload();
  await expect(page.getByText("Private local edit")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/demo");
  await expect(other.getByRole("heading", { name: "Start exploring" })).toBeVisible();
  await expect(other.getByText("Private local edit")).toHaveCount(0);
  expect((await page.request.get("/api/documents/example")).status()).toBe(401);
  await page.getByRole("button", { name: "Exit demo" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Exit demo" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test("a new note is searchable and linked from the reader and the graph", async ({ page }) => {
  await page.getByRole("button", { name: "New document" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Field guide");
  await writeSource(page, "Review the [[Launch plan]] before sunset.");
  await save(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Field guide" })).toBeFocused();
  await main.getByRole("link", { name: "Launch plan", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Launch plan" })).toBeVisible();
  await page.getByRole("link", { name: "Field guide", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Field guide" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Demo workspace" });
  await nav.getByRole("button", { name: "Knowledge graph" }).click();
  await main.getByRole("link", { name: /^Launch plan,/ }).click();
  await expect(main.getByRole("heading", { name: "Launch plan" })).toBeVisible();
  const search = nav.getByRole("searchbox");
  await search.fill("sunset");
  await expect(nav.getByRole("button", { name: "Team handbook" })).toHaveCount(0);
  await search.press("Enter");
  await expect(main.getByRole("heading", { name: "Field guide" })).toBeVisible();
});

test("slash commands and wiki suggestions write real Markdown and update backlinks", async ({ page }) => {
  await page.getByRole("button", { name: "New document" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Trail journal");
  const editor = blocks(page);
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type("/h2");
  await expect(page.getByRole("option", { name: /^Heading 2/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("At the lookout");
  await page.keyboard.press("Enter");
  await page.keyboard.type("See [[Launch");
  await page.getByRole("option", { name: /^Launch plan/ }).click();
  await expect(editor.getByRole("heading", { name: "At the lookout", level: 2 })).toBeVisible();

  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(source(page)).toHaveValue(/## At the lookout\n+See \[\[Launch plan\]\]/);
  await source(page).fill("## At the lookout\n\nSee [[Launch plan]]\n\nThe tide is");
  await page.getByRole("button", { name: "Blocks", exact: true }).click();
  await expect(editor).toContainText("The tide is");
  await editor.press("Control+End");
  await page.keyboard.type(" rising.");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("The tide is rising.")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Launch plan", exact: true }).click();
  await page.getByRole("link", { name: "Trail journal", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Trail journal" })).toBeVisible();
});

test("block edits survive cancel, source switches and immediate save", async ({ page }) => {
  await page.getByRole("navigation").getByRole("button", { name: "Launch plan" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const task = blocks(page).getByRole("checkbox", { name: "Mark task complete" }).first();
  await expect(task).toBeVisible();
  await task.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(source(page)).toHaveValue(/- \[x\] Test the new trail markers/i);
  const raw = "## Two spaces  \n\nKeep these exact bytes.\n\n";
  await source(page).fill(raw);
  await page.getByRole("button", { name: "Blocks", exact: true }).click();
  await expect(blocks(page)).toContainText("Keep these exact bytes.");
  await save(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(source(page)).toHaveValue(raw);
});

test("editing stays local even with app URLs, images, unmatched page names and file pastes", async ({ page }) => {
  const requests: string[] = [];
  const privateAsset = "/api/assets/12345678-1234-7123-8123-123456789abc";
  await page.route(/\/api\/|https:\/\/outside\.invalid/, route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await edit(page, `[private](/api/documents/example) [web](https://outside.invalid/) ![photo](${privateAsset})\n\nStart here`);
  await page.getByRole("button", { name: "Blocks", exact: true }).click();
  const editor = blocks(page);
  await expect(editor).toContainText("private");
  await expect(editor.locator("a[href], img[src]")).toHaveCount(0);
  await editor.getByText("private", { exact: true }).click();
  await expect(page.getByRole("group", { name: "Link", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open link" })).toHaveCount(0);
  await editor.press("Escape");
  await placeCaretAtEnd(editor.getByText("Start here", { exact: true }));
  await editor.press("Enter");
  await page.keyboard.type("[[Missing note");
  await expect(page.locator("p").filter({ hasText: "No matching documents." })).toBeVisible();
  await expect(page.getByRole("option", { name: /Create page/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await editor.evaluate((node, src) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/html", '<table><tr><td>Clipboard sample</td></tr><tr><td><img src="' + src + '"></td></tr></table>');
    node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  }, privateAsset);
  await expect(editor).toContainText("Clipboard sample");
  await expect(editor.locator("a[href], img[src]")).toHaveCount(0);
  await editor.evaluate(node => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File(["synthetic image"], "test.png", { type: "image/png" }));
    node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  });
  await expect(page.getByText(/uploads are disabled/i)).toBeVisible();
  await save(page);
  await expect(page.getByRole("main").locator("a[href]:not([href^='#']), img[src]")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("the sample connects field notes to a route, search and an optional separate sign-in", async ({ page }) => {
  const main = page.getByRole("main");
  const signIn = page.getByRole("link", { name: "Sign in", exact: true });
  await expect(signIn).toHaveAttribute("href", "/login");
  await expect(signIn).toHaveAttribute("target", "_blank");
  await expect(signIn).toHaveAttribute("rel", /noopener/);
  await main.getByRole("link", { name: "Lighthouse loop", exact: true }).click();
  await main.getByRole("link", { name: "Field research", exact: true }).click();
  await expect(page.getByRole("link", { name: "Lighthouse loop", exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Demo workspace" });
  await nav.getByRole("searchbox").fill("breakwater");
  await expect(nav.getByRole("button", { name: "Lighthouse loop" })).toBeVisible();
  await expect(nav.getByText(/breakwater/i)).toBeVisible();
  await nav.getByRole("searchbox").press("Enter");
  await expect(main.getByRole("heading", { name: "Lighthouse loop" })).toBeVisible();
});

test.describe("phone", () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });

  test("a visitor can find a page, insert a block by touch and save from the visible toolbar", async ({ page }) => {
    await page.getByRole("button", { name: "Open menu" }).tap();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("searchbox").fill("breakwater");
    const route = drawer.getByRole("button", { name: "Lighthouse loop" });
    await expect(route).toBeVisible();
    await route.tap();
    await expect(page.getByRole("heading", { name: "Lighthouse loop" })).toBeVisible();
    await page.getByRole("button", { name: "Edit", exact: true }).tap();
    const editor = blocks(page);
    await expect(editor).toBeVisible();
    await editor.tap();
    await editor.press("Control+End");
    await editor.press("Enter");
    const formatting = page.getByRole("toolbar", { name: "Text formatting" });
    await formatting.getByRole("button", { name: "Block commands" }).tap();
    await page.getByRole("option", { name: /^Heading 2/ }).tap();
    await page.keyboard.type("Check the tide");
    await expect(editor.getByRole("heading", { name: "Check the tide", level: 2 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await save(page);
    await expect(page.getByRole("heading", { name: "Check the tide", level: 2 })).toBeVisible();
  });
});

test("saved callouts and toggles are readable without enabling private links", async ({ page }) => {
  await edit(page, "> [!TIP]\n> Bring water.\n\n<details>\n<summary>Route details</summary>\n\n[Trail](/api/documents/private)\n\n</details>");
  await save(page);
  const main = page.getByRole("main");
  await expect(main.getByRole("note")).toContainText("Bring water.");
  await expect(main.locator("summary")).toHaveText("Route details");
  await main.locator("summary").click();
  await expect(main.getByText("Trail", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "Trail" })).toHaveCount(0);
});

test("the guest slash menu does not update another workspace’s command history", async ({ page }) => {
  const before = await page.evaluate(() => JSON.stringify(localStorage));
  await page.getByRole("button", { name: "New document" }).click();
  await blocks(page).click();
  await page.keyboard.type("/quote");
  await page.getByRole("option", { name: /^Quote/ }).click();
  await expect(blocks(page).locator("blockquote")).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);
});

test("formatting in the demo leaves the browser’s text style preferences alone", async ({ page }) => {
  const before = await page.evaluate(() => JSON.stringify(localStorage));
  await page.getByRole("button", { name: "New document" }).click();
  await blocks(page).click();
  await page.keyboard.type("Sunrise");
  await page.keyboard.press("Shift+Home");
  await page.getByRole("button", { name: "Text style", exact: true }).click();
  await page.getByRole("button", { name: /Text color blue/i }).click();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);
});

test.describe("touch formatting", () => {
  test.use({ viewport: { width: 430, height: 844 }, hasTouch: true, isMobile: true });

  test("pinning a demo shortcut leaves the browser’s toolbar preference alone", async ({ page }) => {
    const before = await page.evaluate(() => JSON.stringify(localStorage));
    await page.getByRole("button", { name: "Edit", exact: true }).tap();
    await blocks(page).locator("p").first().tap();
    const bar = page.getByRole("toolbar", { name: "Text formatting" });
    await bar.getByRole("button", { name: "Pin shortcut" }).tap();
    await bar.getByRole("button", { name: "Italic" }).tap();
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);
  });
});

test("Enter opens the matching title ahead of notes that mention it", async ({ page }) => {
  const search = page.getByRole("searchbox");
  await search.fill("launch plan");
  await search.press("Enter");
  await expect(page.getByRole("heading", { name: "Launch plan", exact: true })).toBeVisible();
});

test("the block menu duplicates headings without offering workspace-only links or moves", async ({ page }) => {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const section = blocks(page).getByRole("heading", { name: "Start exploring" });
  await placeCaretAtEnd(section);
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Tab");
  const actions = page.getByRole("button", { name: "Move block", exact: true });
  await expect(actions).toBeFocused();
  await actions.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Block actions" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Copy link|Turn into page|Move to|Copy to|Comment/ })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
  await expect(section).toHaveCount(2);
  await save(page);
  await expect(page.getByRole("heading", { name: "Start exploring" })).toHaveCount(2);
});

test("the keyboard mode switch keeps focus and the next keystroke in the same draft", async ({ page }) => {
  await page.getByRole("button", { name: "New document" }).click();
  await page.getByLabel("Title", { exact: true }).fill("High tide");
  await blocks(page).click();
  await page.keyboard.type("Keep");
  await page.keyboard.press("Control+/");
  await expect(source(page)).toBeFocused();
  await page.keyboard.press("Control+/");
  await expect(blocks(page)).toBeFocused();
  await page.keyboard.type(" going.");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Keep going.", { exact: true })).toBeVisible();
});

test("a failed editor download leaves the Markdown editable through a retry", async ({ page }) => {
  const scripts = "**/_next/static/chunks/**";
  await page.route(scripts, route => route.request().resourceType() === "script" ? route.abort() : route.continue());
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByText(/Blocks couldn’t load/)).toBeVisible();
  await expect(source(page)).toHaveValue(/Start exploring/);
  await source(page).fill("Keep editing during an outage.");
  await page.unroute(scripts);
  await page.getByRole("button", { name: "Blocks", exact: true }).click();
  await expect(blocks(page)).toContainText("Keep editing during an outage.");
  await save(page);
  await expect(page.getByText("Keep editing during an outage.", { exact: true })).toBeVisible();
});
