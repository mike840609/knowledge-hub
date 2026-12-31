import { expectCaret } from "./fixtures/editor-caret";
import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * Typing rules and keys of the rendered editor, driven the way a person drives them
 * (docs/superpowers/specs/2026-11-15-editor-notion-parity-design.md, decisions 1-8). Everything is saved
 * and read back through export, links included. It writes into the E2E user's My Space, so it sorts last
 * for the reasons zz-wikilinks-composer.spec.ts gives.
 */

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const composer = (page: Page) => page.locator("main");

async function createNote(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`;
}

async function openEditor(page: Page, documentUrl: string) {
  await page.goto(documentUrl);
  const surface = composer(page).getByRole("textbox", { name: "Content" });
  await expect(surface).toBeEditable(ROUND_TRIP);
  // The middle of the first paragraph can be a link to another note.
  await surface.focus();
  await expect(surface).toBeFocused();
  await page.keyboard.press("Control+End");
  await expectCaret(surface);
  return surface;
}

async function save(page: Page) {
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const documentId = new URL(page.url()).pathname.split("/").at(-1);
  const exported = await page.request.get(`/api/documents/${documentId}/export`);
  expect(exported.ok()).toBe(true);
  return exported.text();
}

test.describe("typing rules and keys in the rendered editor", () => {
  test("a mark ends at its closing delimiter, and typographic replacements undo with one Backspace", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Typing"), "Start"));
    await page.keyboard.press("Enter");
    await page.keyboard.type("**bold** plain *it* more");
    await expect(surface.locator("strong")).toHaveText("bold");
    await expect(surface.locator("em")).toHaveText("it");
    await expect(surface.locator("p").last()).toHaveText("bold plain it more");
    await page.keyboard.press("Enter");
    await page.keyboard.type("a -> b (c)");
    await expect(surface.locator("p").last()).toHaveText("a → b ©");
    await page.keyboard.press("Backspace");
    await expect(surface.locator("p").last()).toHaveText("a → b (c)");
    const markdown = await save(page);
    expect(markdown).toContain("**bold** plain *it* more");
  });

  test("[] makes a to-do item that saves as - [ ]", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Todo"), "Start"));
    await page.keyboard.press("Enter");
    await page.keyboard.type("[] first");
    await expect(surface.locator("li[data-checked]")).toHaveCount(1);
    expect(await save(page)).toContain("- [ ] first");
  });

  test("Escape selects the block, Escape again returns to the text, Backspace removes the block, and links survive", async ({ page }) => {
    const stamp = unique("Escape");
    const workspaceId = await mySpace(page);
    const targetUrl = await createNote(page, workspaceId, `Target ${stamp}`, "The target.");
    expect(targetUrl).toBeTruthy();
    const surface = await openEditor(page, await createNote(page, workspaceId, `Source ${stamp}`, `Linked: see [[Target ${stamp}]].\n\nSecond.`));
    // Dirty first: Esc on an untouched document leaves the page, as the composer has always had it.
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("End");
    await page.keyboard.type(" Edited.");
    await page.keyboard.press("Escape");
    const selected = surface.locator(".ProseMirror-selectednode");
    await expect(selected).toHaveCount(1);
    await expect(selected).toContainText("Linked");
    await expect(selected).toHaveCSS("background-color", /^(?!rgba\(0, 0, 0, 0\))/);
    // The browser's own selection stands over the block's text as a carrier only: it is not drawn there, and is anywhere else.
    const highlight = (element: Element) => [element, ...element.querySelectorAll("*")].map((part) => getComputedStyle(part, "::selection").backgroundColor);
    expect(new Set(await selected.evaluate(highlight))).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
    expect(await surface.locator("p").last().evaluate(highlight)).not.toContain("rgba(0, 0, 0, 0)");
    await page.keyboard.press("Escape");
    await expect(selected).toHaveCount(0);
    expect(await surface.locator("p").first().evaluate(highlight)).not.toContain("rgba(0, 0, 0, 0)");
    await page.keyboard.type("!");
    await expect(surface.locator("p").first()).toContainText("!Linked");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Shift+ArrowDown");
    await expect(surface.locator("p").first()).toHaveText("Second.");
    await page.keyboard.press("Control+d");
    await expect(surface.locator("p")).toHaveCount(3);
    // The copy takes the caret; Escape selects it as a block, and Backspace removes it.
    await page.keyboard.press("Escape");
    await expect(selected).toHaveCount(1);
    await page.keyboard.press("Backspace");
    await expect(surface.locator("p")).toHaveCount(2);
    await expect(surface.locator("[data-kh-wiki-raw]")).toHaveCount(1);
    expect(await save(page)).toContain(`[[Target ${stamp}]]`);
  });

  // Live code block spec, decisions 10 and 12: typed as Notion's is, and undone by Backspace while empty.
  test("``` and a language then Enter makes a code block; Backspace in it while empty makes it a paragraph", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const target = unique("Target");
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Fence enter"), `Start\n\nSee [[${target}]]`));
    await surface.locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("```py");
    await page.keyboard.press("Enter");
    await expect(surface.locator("pre:visible")).toHaveCount(1);
    await page.keyboard.type("x = 1");
    await expect(surface.locator("pre:visible code")).toHaveText("x = 1");
    // Polled: the status can still read saved from before the keys, for a moment.
    await expect.poll(() => save(page), ROUND_TRIP).toContain("```py\nx = 1\n```");
    expect(await save(page)).toContain(`[[${target}]]`);
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(surface.locator("pre")).toHaveCount(0);
    await expect.poll(() => save(page), ROUND_TRIP).not.toContain("```");
    expect(await save(page)).toContain(`[[${target}]]`);
  });

  test("Mod-a selects the block's text, then the whole document", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("SelectAll"), "First block\n\nSecond block"));
    await surface.locator("p").last().click();
    await page.waitForTimeout(150); // ProseMirror learns of a click's caret on `selectionchange`, a task later.
    const selection = () => page.evaluate(() => window.getSelection()?.toString() ?? "");
    await page.keyboard.press("Control+a");
    expect((await selection()).trim()).toBe("Second block");
    await page.keyboard.press("Control+a");
    const everything = await selection();
    expect(everything).toContain("First block");
    expect(everything).toContain("Second block");
    await expect(surface).toBeFocused();
  });

  test("Mod-Shift-8 makes a bulleted list and Backspace at a heading's start makes a paragraph", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Keys"), "Item\n\n## Head"));
    await page.keyboard.press("Control+Home");
    await expectCaret(surface.locator("p").first(), 0);
    await page.keyboard.press("Control+Shift+8");
    await expect(surface.locator("ul > li")).toHaveCount(1);
    await surface.locator("h2").click();
    await page.keyboard.press("Home");
    await expectCaret(surface.locator("h2"), 0);
    await page.keyboard.press("Backspace");
    await expect(surface.locator("h2")).toHaveCount(0);
    await expect(surface.locator(":scope > p")).toHaveText(["Head"]);
    await expect(surface.locator("ul > li")).toHaveCount(1);
  });

  test("Escape belongs to the block menu, the link field and the code editor before it selects a block", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Precedence"), "First words here\n\n```js\nconst x = 1;\n```\n\nLast"));
    const selected = surface.locator(".ProseMirror-selectednode");
    const settle = () => page.waitForTimeout(150);

    // (a) The block menu: Escape closes it and does not select the block.
    await surface.locator("p").first().click();
    await page.keyboard.press("Home");
    await settle();
    await page.keyboard.press("Alt+F10");
    await expect(page.getByRole("button", { name: "Add block below" })).toBeFocused();
    await page.getByRole("button", { name: "Move block" }).click();
    const menu = page.getByRole("menu", { name: "Block actions" });
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(selected).toHaveCount(0);

    // (b) The toolbar's link field: Escape closes the field and does not select the block.
    // ProseMirror reads a click's caret on `selectionchange`: a key pressed before then selects from the
    // old caret, or nothing, and no toolbar shows. Settle between steps, and select again if it did not.
    const toolbar = page.getByRole("toolbar", { name: "Formatting" }).or(page.locator('[aria-label="Formatting"]'));
    for (let attempt = 0; attempt < 3 && !(await toolbar.isVisible()); attempt++) {
      await surface.locator("p").first().click();
      await settle();
      await page.keyboard.press("Home");
      await settle();
      await page.keyboard.press("Shift+Control+ArrowRight");
      await settle();
    }
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole("button", { name: "Link", exact: true }).click();
    const field = page.getByLabel("Link address");
    await expect(field).toBeVisible();
    await field.press("Escape");
    await expect(field).toBeHidden();
    await expect(selected).toHaveCount(0);

    // (c) The code: Escape inside it selects the block (live code block spec, decision 6). A caret in the last
    // paragraph first, so the toolbar (b) left over the words is gone before the code is pressed.
    await surface.locator("p").last().click();
    await settle();
    await surface.locator("pre:visible code").click();
    await settle();
    await page.keyboard.press("Escape");
    await settle();
    // Escape selects the code block, which stays its code; a second returns to the code.
    await expect(selected).toHaveCount(1);
    await expect(surface.locator("pre:visible code")).toBeVisible();
    await page.keyboard.press("Escape");
    await settle();
    await expect(selected).toHaveCount(0);
  });

  // 2026-12-05 block search spec: Mod-Shift-K lists the block's actions; Mod-/ is still the Markdown source's.
  test("Control+Shift+K searches the block's actions and runs one, and Control+/ still shows the Markdown source", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Block search"), "Start\n\nSecond"));
    const field = page.getByRole("combobox", { name: "Search block actions" });
    // ProseMirror learns of a caret the browser moved on `selectionchange`, a task later than the key: the list can open for
    // the first block. "Move up" is offered only below the first block, so wait for it, and put the caret in "Second" again if not.
    for (let attempt = 0; attempt < 3; attempt++) {
      await surface.locator("p").last().click();
      await page.waitForTimeout(150);
      await page.keyboard.press("Control+Shift+K");
      await expect(field).toBeFocused();
      if (await page.getByRole("option", { name: "Move up", exact: true }).isVisible()) break;
      await page.keyboard.press("Escape");
      await expect(field).toBeHidden();
    }
    await expect(page.getByRole("option", { name: "Move up", exact: true })).toBeVisible();
    await page.keyboard.type("heading 1");
    await expect(page.getByRole("option")).toHaveText(["Turn into Heading 1", "Turn into Toggle heading 1"]);
    await page.keyboard.press("Enter");
    await expect(field).toBeHidden();
    await expect(surface.locator("h1")).toHaveText("Second");
    // The caret is back in the text, where Turn into leaves it (the block's start): typing goes into the heading.
    await page.keyboard.type("!");
    await expect(surface.locator("h1")).toHaveText("!Second");
    expect(await save(page)).toContain("# !Second");
    await page.keyboard.press("Control+Shift+K");
    await page.keyboard.press("Escape");
    await expect(field).toBeHidden();
    await page.keyboard.press("Control+/");
    await expect(page.getByRole("button", { name: "Markdown source" })).toHaveAttribute("aria-pressed", "true");
  });
});
