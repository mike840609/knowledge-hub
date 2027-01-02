import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";
import { pressMenuKey } from "./fixtures/context-menu";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * The block controls and the "/" list of the rendered editor. Both rewrite the document through the
 * editor people get, so both are held to the wikilink rule: what is saved is read back, links
 * included. Nothing here types through the Markdown source view.
 *
 * It writes linked documents into the E2E user's My Space, so it sorts last for the reasons
 * zz-wikilinks-composer.spec.ts gives.
 */

function unique(label: string) {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** The inline document and new-note composer share the main landmark. */
function composer(page: Page) {
  return page.locator("main");
}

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
  await surface.locator("p").first().click();
  await page.keyboard.press("Home");
  return surface;
}

/** Wait for autosave, then read the persisted Markdown through export. */
async function save(page: Page) {
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const documentId = new URL(page.url()).pathname.split("/").at(-1);
  const exported = await page.request.get(`/api/documents/${documentId}/export`);
  expect(exported.ok()).toBe(true);
  return exported.text();
}

test.describe("blocks in the rendered editor", () => {
  test("a focused block grip keeps its keyboard target as the pointer moves", async ({ page }) => {
    const url = await createNote(page, await mySpace(page), unique("Keyboard grip"), "First\n\nSecond\n\nThird");
    const editor = await openEditor(page, url);
    const paragraphs = editor.locator("p");
    await paragraphs.first().click();
    await page.keyboard.press("Alt+F10");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Move block", exact: true })).toBeFocused();
    const box = (await editor.boundingBox())!;
    const last = (await paragraphs.last().boundingBox())!;
    await page.mouse.move(box.x + 8, last.y + last.height / 2);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
    await expect(paragraphs).toHaveText(["First", "First", "Second", "Third"]);
  });

  test("grip context menu targets the hovered block without starting a move", async ({ page }) => {
    const url = await createNote(page, await mySpace(page), unique("Grip"), "First\n\nSecond\n\nThird");
    const editor = await openEditor(page, url);
    const paragraphs = editor.locator("p");
    const grip = page.getByRole("button", { name: "Move block", exact: true });
    await paragraphs.nth(1).hover({ position: { x: 8, y: 8 } });
    await grip.click({ button: "right" });
    const duplicate = page.getByRole("menuitem", { name: "Duplicate", exact: true });
    await expect(duplicate).toBeVisible();
    await expect(paragraphs).toHaveText(["First", "Second", "Third"]);
    await page.keyboard.press("Escape");
    await expect(grip).toBeFocused();
    await pressMenuKey(grip);
    await expect(duplicate).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(grip).toBeFocused();
    await page.keyboard.press("Shift+F10");
    await duplicate.click();
    await expect(paragraphs).toHaveText(["First", "Second", "Second", "Third"]);
  });

  test("slash Duplicate copies the paragraph and undoes without restoring the query", async ({ page }) => {
    const url = await createNote(page, await mySpace(page), unique("Duplicate"), "Original paragraph");
    const surface = await openEditor(page, url);
    await page.keyboard.press("End");
    await page.keyboard.insertText(" /複製");
    await expect(page.getByRole("option", { name: /^Duplicate/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(surface.locator("p")).toHaveText(["Original paragraph", "Original paragraph"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(surface.locator("p")).toHaveText(["Original paragraph"]);
  });

  test("slash Turn edits the current paragraph, keeps its caret and undoes cleanly", async ({ page }) => {
    const url = await createNote(page, await mySpace(page), unique("Turn paragraph"), "**Review** this note");
    const surface = await openEditor(page, url);
    await page.keyboard.press("End");
    await page.keyboard.type(" /turn todo");
    await expect(page.getByRole("option", { name: /^Turn into to-do/i })).toBeVisible();
    await page.keyboard.press("Enter");
    const item = surface.locator("li");
    await expect(item).toHaveText(/Review this note/);
    await expect(item.locator("strong")).toHaveText("Review");
    await page.keyboard.insertText(" today");
    await expect(item).toHaveText(/Review this note today/);
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(surface.locator("li")).toHaveCount(0);
    await expect(surface.locator("p")).toHaveText(["Review this note"]);
    await expect(surface.locator("strong")).toHaveText("Review");
    await page.keyboard.press("End");
    await page.keyboard.insertText(" /轉為引用");
    await page.keyboard.press("Enter");
    await expect(surface.locator("blockquote")).toHaveText("Review this note");
    expect(await save(page)).toContain("> **Review** this note");
  });

  test("Toggle paragraph actions move and duplicate just the chosen answer", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    const markdown = "Before\n\n<details open>\n<summary>FAQ</summary>\n\nFirst\n\n**Second**\n\nThird\n\n</details>\n\nAfter";
    const url = await createNote(page, await mySpace(page), unique("Toggle answers"), markdown);
    const surface = await openEditor(page, url);
    const paragraphs = surface.locator("details [data-details-body] > p");
    await expect(paragraphs).toHaveText(["First", "Second", "Third"]);
    const second = paragraphs.nth(1).locator("strong");
    await second.click();
    await expect.poll(() => second.evaluate(text => text.contains(window.getSelection()?.focusNode ?? null))).toBe(true);
    // Give ProseMirror the browser's caret before asking for this paragraph's actions.
    await page.evaluate(() => {
      document.dispatchEvent(new Event("selectionchange"));
      return new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    });
    await page.keyboard.press("ControlOrMeta+Shift+K");
    await page.getByRole("option", { name: "Move up", exact: true }).click();
    await expect(paragraphs).toHaveText(["Second", "First", "Third"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(paragraphs).toHaveText(["First", "Second", "Third"]);
    // Approach the paragraph from the editor gutter, as a pointer user opening the grip does.
    const editorBox = (await surface.boundingBox())!;
    const paragraphBox = (await paragraphs.nth(1).boundingBox())!;
    await page.mouse.move(editorBox.x + 8, paragraphBox.y + paragraphBox.height / 2);
    await page.getByRole("button", { name: "Move block", exact: true }).click();
    await page.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
    await expect(paragraphs).toHaveText(["First", "Second", "Second", "Third"]);
    expect(await save(page)).toMatch(/First\s+\*\*Second\*\*\s+\*\*Second\*\*\s+Third/);
    await page.reload();
    await expect(surface).toBeEditable(ROUND_TRIP);
    await expect(surface.locator("summary")).toHaveText("FAQ");
    await expect(paragraphs).toHaveText(["First", "Second", "Second", "Third"]);
    await expect(surface.locator("details")).toHaveCount(1);
  });

  test("focusing the inline editor preserves the reading layout from title to text", async ({ page }) => {
    const stamp = unique("Measure");
    const workspaceId = await mySpace(page);
    const prose = "A paragraph long enough to fill the measure of the reading column, so its width says where the column ends as well as where it begins.";
    const sections = `${prose}\n\n## First part\n\n${prose}\n\n## Second part\n\n${prose}`;
    // One with the title above the text, one whose text opens with its own # heading.
    const typed = await createNote(page, workspaceId, `Measure ${stamp}`, sections);
    const owned = await createNote(page, workspaceId, `Owned ${stamp}`, `# Owned ${stamp}\n\n${sections}`);
    const box = async (locator: ReturnType<Page["locator"]>) => {
      if ((await locator.count()) === 0) return null;
      const found = await locator.first().boundingBox();
      return found && { x: Math.round(found.x), y: Math.round(found.y), width: Math.round(found.width) };
    };
    // A phone; a pane narrow enough for the outline to sit above the text; wide enough for its rail; very wide.
    for (const width of [390, 1100, 1600, 2560]) {
      for (const url of [typed, owned]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(url);
        const surface = composer(page).getByRole("textbox", { name: "Content" });
        await expect(surface).toBeEditable(ROUND_TRIP);
        const article = page.locator("main article");
        await expect(article.locator("p").first()).toBeVisible();
        const read = {
          title: await box(composer(page).getByRole("textbox", { name: "Title" })),
          h1: await box(article.locator("h1")),
          text: await box(article.locator("p")),
          heading: await box(article.locator("h2")),
        };
        await surface.locator("p").first().click();
        const edit = {
          title: await box(composer(page).getByRole("textbox", { name: "Title" })),
          h1: await box(surface.locator("h1")),
          text: await box(surface.locator("p")),
          heading: await box(surface.locator("h2")),
        };
        expect(read.text, `at ${width}px`).not.toBeNull();
        expect(edit, `${url} at ${width}px`).toEqual(read);
      }
    }
  });

  test("with the workspace sidebar expanded, the block controls sit left of the text at 1440px and wider, where reading puts it", async ({ page }) => {
    const stamp = unique("Gutter");
    const workspaceId = await mySpace(page);
    const prose = "A paragraph long enough to fill the measure of the reading column, so its width says where the column ends as well as where it begins.";
    const url = await createNote(page, workspaceId, `Gutter ${stamp}`, `${prose}\n\n## A heading\n\n${prose}`);
    const box = async (locator: ReturnType<Page["locator"]>) => {
      const found = await locator.first().boundingBox();
      return found && { x: Math.round(found.x), y: Math.round(found.y), width: Math.round(found.width) };
    };
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      // Compare the reader and editor with the workspace sidebar expanded.
      await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
      await expect(page.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
      const surface = composer(page).getByRole("textbox", { name: "Content" });
      await expect(surface).toBeEditable(ROUND_TRIP);
      const article = page.locator("main article");
      await expect(article.locator("p").first()).toBeVisible();
      const read = { text: await box(article.locator("p")), heading: await box(article.locator("h2")) };
      await surface.locator("p").first().click();
      const edit = { text: await box(surface.locator("p")), heading: await box(surface.locator("h2")) };
      expect(edit, `at ${width}px`).toEqual(read);

      const pane = (await page.getByRole("region", { name: "Document content" }).boundingBox())!;
      const gutter = page.getByRole("group", { name: "Block actions" });
      for (const block of [surface.locator("p").first(), surface.locator("h2")]) {
        const text = (await block.boundingBox())!;
        await page.mouse.move(text.x - 20, text.y + Math.min(10, text.height / 2));
        await expect(gutter).toBeVisible();
        const controls = (await gutter.boundingBox())!;
        // Both controls stand in the gutter: inside the pane, and wholly left of the text.
        expect(controls.x, `at ${width}px`).toBeGreaterThanOrEqual(pane.x);
        expect(controls.x + controls.width, `at ${width}px`).toBeLessThanOrEqual(text.x);
        await expect(page.getByRole("button", { name: "Add block below" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Move block" })).toBeVisible();
      }
    }
  });

  test("Details open while reading stays open while editing, and the text beside it stays put", async ({ page }) => {
    const stamp = unique("Details");
    const workspaceId = await mySpace(page);
    const url = await createNote(page, workspaceId, `Details ${stamp}`, "A paragraph long enough to fill the measure of the reading column, so its width says where the column ends as well as where it begins.");
    const panel = page.getByRole("complementary", { name: "Document details", exact: true });
    const text = async (locator: ReturnType<Page["locator"]>) => {
      const found = await locator.first().boundingBox();
      return found && { x: Math.round(found.x), y: Math.round(found.y), width: Math.round(found.width) };
    };
    for (const width of [1600, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      await expect(composer(page).getByRole("textbox", { name: "Content" })).toBeEditable(ROUND_TRIP);
      await page.getByRole("button", { name: "Details", exact: true }).first().click();
      await expect(panel).toBeVisible();
      const read = await text(page.locator("main article p"));
      const surface = composer(page).getByRole("textbox", { name: "Content" });
      await surface.locator("p").first().click();
      await expect(surface).toBeFocused(ROUND_TRIP);
      await expect(panel).toBeVisible();
      expect(await text(surface.locator("p")), `editing at ${width}px`).toEqual(read);
      await page.keyboard.press("End");
      await page.keyboard.type(" Saved inline.");
      await save(page);
      await expect(page).not.toHaveURL(/\/edit$/, ROUND_TRIP);
      await expect(panel).toBeVisible();
      expect(await text(page.locator("main article p")), `after autosave at ${width}px`).toEqual(read);
    }
  });

  test("a paragraph with a wikilink is moved from the keyboard, and the saved document still links", async ({ page }) => {
    const stamp = unique("Move");
    const target = `Target ${stamp}`;
    const workspaceId = await mySpace(page);
    const targetUrl = await createNote(page, workspaceId, target, "The target document.");
    const sourceUrl = await createNote(page, workspaceId, `Source ${stamp}`, `Linked: see [[${target}]].\n\nSecond paragraph.`);

    const surface = await openEditor(page, sourceUrl);
    await expect(surface.locator("[data-kh-wiki-raw]")).toHaveCount(1);
    await page.keyboard.press("Alt+F10");
    await expect(page.getByRole("button", { name: "Add block below" })).toBeFocused();
    await page.getByRole("button", { name: "Move block" }).click();
    await page.getByRole("menuitem", { name: "Move down" }).click();
    await expect(surface.locator("p").first()).toHaveText("Second paragraph.");
    await expect(surface.locator("[data-kh-wiki-raw]")).toHaveCount(1);

    const markdown = await save(page);
    expect(markdown.indexOf("Second paragraph.")).toBeLessThan(markdown.indexOf(`[[${target}]]`));
    expect(markdown).toContain(`Linked: see [[${target}]].`);
    expect(markdown).not.toContain("\\[");

    await expect(page.locator("article").first().getByRole("link", { name: target, exact: true })).toBeVisible(ROUND_TRIP);
    await page.goto(targetUrl);
    await expect(page.locator("[data-backlinks]").getByRole("heading", { name: "Linked from 1 document" })).toBeVisible(ROUND_TRIP);
  });

  test("a copied block link reaches the same paragraph after it moves and saves", async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const workspaceId = await mySpace(page);
    const target = "The paragraph with a link.";
    const filler = Array.from({ length: 32 }, (_, index) => `Earlier paragraph ${index + 1}.`);
    const url = await createNote(page, workspaceId, unique("Block link"), [...filler, target, "The later paragraph."].join("\n\n"));
    const surface = await openEditor(page, url);
    // The first click activates the page's editor; wait until the target is the visible paragraph before
    // asking the block menu about it, so a click lost to the editor's replacement cannot select block one.
    const targetText = surface.getByText(target, { exact: true });
    await targetText.click();
    await expect(targetText).toBeInViewport();
    await page.keyboard.press("Alt+F10");
    await page.getByRole("button", { name: "Move block" }).click();
    await page.getByRole("menuitem", { name: "Copy link to block" }).click();
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    await expect.poll(clipboard).toMatch(/#kh-block-[0-9a-f-]{36}$/);
    const link = new URL(await clipboard());
    const id = link.hash.slice(1);
    await expect(surface.locator(`[id="${id}"]`)).toHaveText(target);
    await surface.getByText(target, { exact: true }).click();
    await page.keyboard.press("Alt+F10");
    await page.getByRole("button", { name: "Move block" }).click();
    await page.getByRole("menuitem", { name: "Move down" }).click();
    const markdown = await save(page);
    expect(markdown).toContain(id);
    expect(markdown.indexOf(target)).toBeGreaterThan(markdown.indexOf("The later paragraph."));
    await page.goto(link.href);
    const landing = page.locator(`main article [id="${id}"]`).first();
    await expect(landing).toHaveText(target, ROUND_TRIP);
    await expect(landing).toBeInViewport();
  });

  test("a block link lands below the pinned path line", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const id = "kh-block-f81d4fae-7dec-11d0-a765-00a0c91e6bf7";
    const target = "The paragraph a block link points at.";
    const filler = Array.from({ length: 32 }, (_, index) => `Earlier paragraph ${index + 1}.`);
    const url = await createNote(page, workspaceId, unique("Block scroll"), [...filler, `<!-- ${id} -->\n\n${target}`, "A later paragraph."].join("\n\n"));
    await page.goto(`${url}#${id}`);
    const landing = page.locator(`main article [id="${id}"]`).first();
    await expect(landing).toHaveText(target, ROUND_TRIP);
    await expect(landing).toBeInViewport();
    const crumb = page.getByRole("region", { name: "Document content" }).getByRole("navigation", { name: "Breadcrumb" });
    await expect.poll(async () => {
      const [targetBox, crumbBox] = await Promise.all([landing.boundingBox(), crumb.boundingBox()]);
      return !!targetBox && !!crumbBox && Math.round(targetBox.y) >= Math.round(crumbBox.y + crumbBox.height);
    }).toBe(true);
  });

  test('"/" opens on a line whose bold word was deleted, and the pick keeps none of the bold', async ({ page }) => {
    // A deleted bold word leaves its formatting for the next key, so that "/" is bold; it opens the list as a plain one
    // does (small-keys spec, decision 4, amended 2026-12-24). Reported on Safari; the engines behave alike.
    const url = await createNote(page, await mySpace(page), unique("Bold slash"), "Opening line.\n\n**gone**");
    await page.goto(url);
    const surface = composer(page).locator('.ProseMirror[aria-label="Content"]');
    await expect(surface).toBeEditable(ROUND_TRIP);
    await surface.locator("p strong").click();
    // The caret at the end of the bold word by the selection itself: End is not a line-end key on macOS.
    await surface.evaluate((root) => {
      const range = document.createRange();
      range.selectNodeContents(root.querySelector("p strong")!);
      range.collapse(false);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    });
    for (let i = 0; i < "gone".length; i++) await page.keyboard.press("Backspace");
    await expect(surface.locator("p")).toHaveText(["Opening line.", ""]);
    await page.keyboard.type("/quo");
    const list = page.getByRole("listbox");
    await expect(list.getByRole("option", { name: /^Quote\b/ })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await page.keyboard.type("Quoted words");
    await expect(surface.locator("blockquote")).toHaveText("Quoted words");
    await expect(surface.locator("blockquote strong")).toHaveCount(0);

    const markdown = await save(page);
    expect(markdown).toContain("> Quoted words");
    expect(markdown).not.toContain("**");
  });

  test('"/" opens after a composition the browser never ended, and its keys pick a block', async ({ page }) => {
    // Safari leaves a compositionstart without its compositionend when the input source is switched (Zhuyin and back).
    // Until a click, every key counted as composing: no keymap ran and "/" never opened the list
    // (2026-12-25-editor-stale-composition-design.md). This is that event, sent as Safari sends it.
    const url = await createNote(page, await mySpace(page), unique("Stale composition"), "Opening line.");
    await openEditor(page, url);
    const surface = composer(page).locator('.ProseMirror[aria-label="Content"]');
    await page.keyboard.press("Alt+F10");
    await page.getByRole("button", { name: "Add block below" }).click();
    await page.keyboard.press("Escape");
    await expect(surface.locator("p[data-placeholder]")).toHaveAttribute("data-placeholder", 'Type "/" for commands');
    await surface.evaluate((dom) => dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" })));
    // Clicking clears ProseMirror's own flag without resuming the surrounding autosave queue.
    await surface.locator("p[data-placeholder]").click();
    await page.keyboard.type("/quo");
    const list = page.getByRole("listbox");
    await expect(list.getByRole("option", { name: /^Quote\b/ })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await page.keyboard.type("Quoted words");
    await expect(surface.locator("blockquote")).toHaveText("Quoted words");
    expect(await save(page)).toContain("> Quoted words");
  });

  test('"/" on an empty line lists the blocks, and the pick is saved as Markdown', async ({ page }) => {
    const workspaceId = await mySpace(page);
    const url = await createNote(page, workspaceId, unique("Slash"), "Opening line.");

    await openEditor(page, url);
    // By its label, not its role: it is a combobox, not a textbox, while the list is open.
    const surface = composer(page).locator('.ProseMirror[aria-label="Content"]');
    // A new empty line from the block controls, below the paragraph the caret is in.
    await page.keyboard.press("Alt+F10");
    await page.getByRole("button", { name: "Add block below" }).click();
    await expect(surface).toBeFocused();
    // + has opened the list already on a "/" of its own; Escape takes the lone "/" back and leaves the
    // empty line, which says which key to press (the document's own empty-state sentence is not it).
    await page.keyboard.press("Escape");
    await expect(surface.locator("p[data-placeholder]")).toHaveAttribute("data-placeholder", 'Type "/" for commands');
    await page.keyboard.type("/quo");
    const list = page.getByRole("listbox");
    await expect(list.getByRole("option", { name: /^Quote\b/ })).toHaveAttribute("aria-selected", "true");
    await expect(list.getByRole("option", { name: /^Turn into quote\b/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await page.keyboard.type("Quoted words");
    await expect(surface.locator("blockquote")).toHaveText("Quoted words");

    const markdown = await save(page);
    expect(markdown).toContain("Opening line.");
    expect(markdown).toContain("> Quoted words");
    expect(markdown).not.toContain("/quo");
    await expect(page.locator("article").first().locator("blockquote")).toHaveText("Quoted words", ROUND_TRIP);
  });

  // 2026-12-24 slash menu columns spec: with nothing after "/", the list is three columns, all in sight.
  test('"/" alone lays every block out in three columns, picked across with the side arrows, never over the line', async ({ page }) => {
    const workspaceId = await mySpace(page);
    const url = await createNote(page, workspaceId, unique("Columns"), "Opening line.");
    await page.setViewportSize({ width: 1440, height: 900 });
    await openEditor(page, url);
    const surface = composer(page).locator('.ProseMirror[aria-label="Content"]');
    await page.keyboard.press("Alt+F10");
    await page.getByRole("button", { name: "Add block below" }).click();
    const list = page.getByRole("listbox", { name: "Block commands" });
    await expect(list).toBeVisible();
    await expect(list).toHaveAttribute("data-layout", "columns");

    const layout = await list.evaluate((element) => {
      const columns = [...element.querySelectorAll<HTMLElement>(".kh-slash-column")].map((column) => column.getBoundingClientRect());
      const box = element.getBoundingClientRect();
      const labels = [...element.querySelectorAll<HTMLElement>('[role="option"] span span:first-child')];
      return {
        lefts: columns.map((column) => Math.round(column.left)),
        tops: columns.map((column) => Math.round(column.top)),
        scrolls: [element, element.querySelector(".kh-slash-columns")!].some((area) => area.scrollHeight > area.clientHeight),
        inside: [...element.querySelectorAll<HTMLElement>('[role="option"]')].every((row) => {
          const rect = row.getBoundingClientRect();
          return rect.top >= box.top && rect.bottom <= box.bottom && rect.left >= box.left && rect.right <= box.right;
        }),
        cut: labels.filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent),
      };
    });
    expect(layout.lefts).toHaveLength(3);
    expect(layout.lefts[0]).toBeLessThan(layout.lefts[1]);
    expect(layout.lefts[1]).toBeLessThan(layout.lefts[2]);
    expect(new Set(layout.tops).size).toBe(1);
    expect(layout).toMatchObject({ scrolls: false, inside: true, cut: [] });

    // A short window: the list fits neither under nor above the line, so it takes the roomier side, cut to fit and
    // scrolling, and never covers the "/" being typed. The window is made 48px too short for it below the line, from
    // where the line and the list are on this page, so fonts and page chrome cannot turn it into a list that fits.
    const line = surface.locator("p").nth(1);
    const [lineAt, natural] = [(await line.boundingBox())!, (await list.boundingBox())!.height];
    expect(lineAt.y - 12, "the list must not fit above the line either").toBeLessThan(natural);
    const short = Math.floor(lineAt.y + lineAt.height + 12 + natural - 48);
    await page.setViewportSize({ width: 1440, height: short });
    // Read in one go in the page, so the resize cannot land between reads; on failure the boxes are the message.
    // Editor updates replace the grid. Resolve it and read its scroll position
    // inside the same evaluation on the persistent listbox.
    const columnScroll = () => list.evaluate(element => {
      const area = element.querySelector(".kh-slash-columns")!;
      return { top: area.scrollTop, overflow: area.scrollHeight > area.clientHeight };
    });
    await expect.poll(() => list.evaluate((element, [lineTop, lineBottom, height]) => {
      const box = element.getBoundingClientRect();
      const area = element.querySelector(".kh-slash-columns")!;
      const clear = box.top >= lineBottom || box.bottom <= lineTop;
      const ok = clear && box.top >= 0 && box.bottom <= height && area.scrollHeight > area.clientHeight;
      return ok ? "cut, clear of the line" : JSON.stringify({ list: [box.top, box.bottom], line: [lineTop, lineBottom], height, scroll: [area.scrollHeight, area.clientHeight] });
    }, [lineAt.y, lineAt.y + lineAt.height, short])).toBe("cut, clear of the line");
    // Only the columns scroll; the footer stays under them.
    await expect(list.locator(".kh-slash-footer")).toBeInViewport();
    // The bottom rows of the tallest column stay in view above the footer as the keys scroll to them:
    // the list's own scrolling does not place it again.
    const selected = list.locator('[role="option"][aria-selected="true"]');
    await page.keyboard.press("ArrowRight");
    for (let step = 0; step < 9; step++) await page.keyboard.press("ArrowDown");
    await expect(selected).toHaveText(/^Diagram/);
    // Read in one go in the page, so a redraw between reads cannot split them; on failure the boxes are the message.
    const inSight = () => list.evaluate((element) => {
      const box = (selector: string) => element.querySelector(selector)!.getBoundingClientRect();
      const [row, area, foot] = [box('[role="option"][aria-selected="true"]'), box(".kh-slash-columns"), box(".kh-slash-footer")];
      const scrolled = element.querySelector(".kh-slash-columns")!.scrollTop;
      const ok = row.top >= area.top - 1 && row.bottom <= area.bottom + 1 && row.bottom <= foot.top + 1 && scrolled > 0;
      return ok ? "in sight" : JSON.stringify({ row: [row.top, row.bottom], area: [area.top, area.bottom], foot: foot.top, scrolled });
    });
    await expect.poll(inSight).toBe("in sight");
    await page.waitForTimeout(200);
    expect(await inSight()).toBe("in sight");
    // A row already in sight is not scrolled to: ArrowUp from Diagram leaves the columns where they were.
    const scrolledAtDiagram = (await columnScroll()).top;
    expect(scrolledAtDiagram).toBeGreaterThan(0);
    await page.keyboard.press("ArrowUp");
    await expect(selected).toHaveText(/^Callout/);
    expect((await columnScroll()).top).toBe(scrolledAtDiagram);
    await page.keyboard.press("ArrowDown");
    await expect(selected).toHaveText(/^Diagram/);

    // Image follows Diagram when uploads are available. It needs one more
    // row of room, and moving back to Diagram should keep that position.
    await page.keyboard.press("ArrowDown");
    await expect(selected).toHaveText(/^Image/);
    await expect.poll(inSight).toBe("in sight");
    const scrolledAtImage = (await columnScroll()).top;
    expect(scrolledAtImage).toBeGreaterThan(scrolledAtDiagram);
    await page.keyboard.press("ArrowUp");
    await expect(selected).toHaveText(/^Diagram/);
    expect((await columnScroll()).top).toBe(scrolledAtImage);
    await page.keyboard.press("ArrowLeft");
    for (let step = 0; step < 7; step++) await page.keyboard.press("ArrowUp");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(columnScroll).toEqual({ top: 0, overflow: false });

    // The columns are the single list wrapped: Basic blocks and Lists, Blocks, Links and Actions.
    await expect(selected).toHaveText(/^Text/);
    // The footer follows the keys while the pointer rests over the list: rows drawn again under a still pointer are not
    // pointed at.
    const footer = list.locator(".kh-slash-footer");
    await list.getByRole("option", { name: /^Diagram/ }).hover();
    await expect(footer).toHaveText("A Mermaid diagram");
    await page.keyboard.press("ArrowRight");
    await expect(selected).toHaveText(/^Quote/);
    await page.waitForTimeout(200);
    expect(await footer.textContent()).toBe("A block quotation");
    await page.mouse.move(4, 4);
    await expect(footer).toHaveText("A block quotation");
    await page.keyboard.press("ArrowRight");
    await expect(selected).toHaveText(/^Page link/);
    await page.keyboard.press("ArrowLeft");
    await expect(selected).toHaveText(/^Quote/);
    await page.keyboard.press("ArrowLeft");
    await expect(selected).toHaveText(/^Text/);
    for (let step = 0; step < 5; step++) await page.keyboard.press("ArrowDown");
    await expect(selected).toHaveText(/^Bulleted list/);
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await page.keyboard.type("Picked across");
    await expect(surface.locator("li")).toHaveText("Picked across");
    expect(await save(page)).toMatch(/^- Picked across$/m);

    // A "/" mid-line is the single column, and ArrowLeft goes back into the words.
    await page.keyboard.type(" /");
    await expect(list).toBeVisible();
    await expect(list).not.toHaveAttribute("data-layout", "columns");
    await page.keyboard.press("ArrowLeft");
    await expect(list).toBeHidden();
    await page.keyboard.press("ArrowRight");
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();

    // A window under 48rem keeps the single ranked column for a "/" alone on its line too.
    await page.keyboard.press("Enter");
    await page.setViewportSize({ width: 700, height: 900 });
    await page.keyboard.type("/");
    await expect(list).toBeVisible();
    await expect(list).not.toHaveAttribute("data-layout", "columns");
    await expect(list.locator(".kh-slash-column")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
  });
});


test("+ opens the \"/\" list on a \"/\" on the new line; Escape takes it back, and a pick saves with its links", async ({ page }) => {
  const stamp = unique("Plus");
  const target = `Target ${stamp}`;
  const workspaceId = await mySpace(page);
  const targetUrl = await createNote(page, workspaceId, target, "The target document.");
  const url = await createNote(page, workspaceId, `Plus ${stamp}`, `Linked: see [[${target}]].`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page, url);
  // By its label, not its role: it is a combobox, not a textbox, while the list is open.
  const surface = composer(page).locator('.ProseMirror[aria-label="Content"]');
  const list = page.getByRole("listbox", { name: "Block commands" });
  const paragraph = surface.locator("p").first();
  const text = (await paragraph.boundingBox())!;

  // The pointer's way: hover the gutter, then +.
  await page.mouse.move(text.x - 20, text.y + 10);
  await page.getByRole("button", { name: "Add block below" }).click();
  await expect(list).toBeVisible();
  await expect(surface).toBeFocused();
  await expect(surface).toHaveAttribute("aria-controls", (await list.getAttribute("id"))!);
  await expect(surface.locator("p")).toHaveCount(2);
  // As Notion's +: the "/" is in sight, and the list is the one a typed "/" opens (decision 15, deviation).
  await expect(surface.locator("p").nth(1)).toHaveText("/");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  // Only the lone "/" was taken back: the line is empty and the caret is in it.
  await expect(surface.locator("p")).toHaveCount(2);
  await expect(surface.locator("p").nth(1)).toHaveText("");
  await page.keyboard.type("Written after Escape.");
  await expect(surface.locator("p").nth(1)).toHaveText("Written after Escape.");
  await expect(list).toBeHidden();

  // A word typed after + is the "/" query, in sight, never silently dropped.
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Enter");
  await expect(list).toBeVisible();
  await page.keyboard.type("Title");
  await expect(surface.locator("p").nth(2)).toHaveText("/Title");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(surface.locator("p").nth(2)).toHaveText("/Title");

  // The keyboard's way: Alt+F10, then + — and what is typed after its "/" filters.
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Enter");
  await expect(list).toBeVisible();
  await page.keyboard.type("h2");
  await expect(list.getByRole("option")).toHaveCount(1);
  await expect(list.getByRole("option", { name: /Heading 2/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(list).toBeHidden();
  await page.keyboard.type("Picked heading");
  await expect(surface.locator("h2")).toHaveText("Picked heading");

  const markdown = await save(page);
  expect(markdown).toContain(`Linked: see [[${target}]].`);
  expect(markdown).toContain("Written after Escape.");
  expect(markdown).toContain("## Picked heading");
  expect(markdown).toMatch(/^\/Title$/m);
  expect(markdown).not.toMatch(/^\/$|^\/?h2|h2Picked|\\\[/m);
  await page.goto(targetUrl);
  await expect(page.locator("[data-backlinks]").getByRole("heading", { name: "Linked from 1 document" })).toBeVisible(ROUND_TRIP);
});

test("slash blocks render while editing and survive save and reopen", async ({ page }, testInfo) => {
  const workspaceId = await mySpace(page);
  const stamp = unique("Rendered blocks");
  const target = `Target ${stamp}`;
  const targetUrl = await createNote(page, workspaceId, target, "Link target.");
  const url = await createNote(page, workspaceId, stamp, "Opening paragraph.");
  let surface = await openEditor(page, url);
  async function insert(query: string) {
    await page.keyboard.press("Alt+F10");
    await page.getByRole("button", { name: "Add block below" }).click();
    // + has written the "/" already.
    await page.keyboard.type(query);
    await page.getByRole("listbox").getByRole("option", { name: new RegExp(query, "i") }).first().click(); // An exact alias ranks first: /toggle is Toggle, not Toggle heading.
  }
  await insert("toggle");
  await expect(surface.locator("details")).toHaveAttribute("open", "");
  // The caret starts in the summary; Enter at its end goes to the body.
  await page.keyboard.type("Project notes");
  await page.keyboard.press("Enter");
  await page.keyboard.type(`See [[${target}]].`);
  const summary = surface.locator("summary");
  await summary.click({ position: { x: 5, y: 8 } });
  await expect(surface.locator("details")).not.toHaveAttribute("open");
  await summary.click({ position: { x: 5, y: 8 } });
  await expect(surface.locator("details")).toHaveAttribute("open", "");
  await insert("callout");
  await page.keyboard.type("A useful note.");
  await expect(surface.locator(".kh-callout-title")).toHaveText("Note");
  await expect(surface.locator(".kh-callout-marker")).toBeHidden();
  await insert("table");
  await page.keyboard.type("Task");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Status");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Rendering");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Ready");
  await expect(surface.locator("table th")).toHaveText(["Task", "Status"]);
  await expect(surface.locator("table tr").nth(1).locator("td")).toHaveText(["Rendering", "Ready"]);
  await page.getByRole("button", { name: /^Row \d+ actions$/ }).click();
  await page.getByRole("menuitem", { name: "Insert row below" }).click();
  await expect(surface.locator("table tr")).toHaveCount(3);
  await page.getByRole("button", { name: /^Column \d+ actions$/ }).click();
  await page.getByRole("menuitem", { name: "Insert column right" }).click();
  await expect(surface.locator("table tr")).toHaveCount(3);
  await expect(surface.locator("table tr").first().locator("th")).toHaveCount(3);
  await expect(surface.locator("table tr").last().locator("td")).toHaveCount(3);
  const editHeight = (await surface.locator("th").first().boundingBox())!.height;
  await page.screenshot({ path: testInfo.outputPath("rendered-blocks-desktop.png"), fullPage: true });
  const markdown = await save(page);
  expect(markdown).toContain(`<summary>Project notes</summary>`);
  expect(markdown).toContain(`[[${target}]]`);
  expect(markdown).toContain("| Task");
  const article = page.locator("article").first();
  await expect(article.getByRole("link", { name: target, exact: true })).toBeVisible(ROUND_TRIP);
  await expect(article.locator("[data-callout]")).toContainText("A useful note.");
  await expect(article.locator("table tr")).toHaveCount(3);
  await expect(article.locator("table tr").first().locator("th")).toHaveCount(3);
  const readHeight = (await article.locator("th").first().boundingBox())!.height;
  expect(Math.abs(editHeight - readHeight)).toBeLessThanOrEqual(1);
  surface = await openEditor(page, url);
  await expect(surface.locator("summary")).toHaveText("Project notes");
  await expect(surface.locator("table tr").nth(1).locator("td").first()).toHaveText("Rendering");
  await expect(surface.locator("table tr")).toHaveCount(3);
  await expect(surface.locator("table tr").first().locator("th")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(surface.locator(".kh-markdown-table")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("rendered-blocks-mobile.png"), fullPage: true });
  await page.goto(targetUrl);
  await expect(page.locator("[data-backlinks]").getByRole("heading", { name: "Linked from 1 document" })).toBeVisible(ROUND_TRIP);
});
