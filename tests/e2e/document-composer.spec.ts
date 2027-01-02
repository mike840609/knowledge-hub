import { expect, test } from "./fixtures/test";
import { showMarkdown } from "./composer-helpers";
import { PERSONAL_WORKSPACE, ROUND_TRIP, unique, composer, createNote, EDITOR_CODE, HELD, holdEditorCode, openEditor } from "./fixtures/document-composer";

test("the rendered editor mounts without hydration or page errors", { tag: "@smoke-legacy" }, async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if ((message.type() === "error" && !/Failed to load resource/.test(text)) || /hydrat/i.test(text)) problems.push(text);
  });
  const url = await createNote(page, unique("Clean Mount"), "# Clean\n\nbody with **bold**");
  const surface = await openEditor(page, url);
  await expect(surface.locator("strong")).toHaveText("bold");
  await page.waitForTimeout(1_000);
  expect(problems).toEqual([]);
  // Strict Mode builds two editors while developing; a production build must hold exactly one.
  await expect(page.locator(".ProseMirror")).toHaveCount(1);
});

test("new documents focus Title while existing documents wait for an editing gesture", async ({ page }) => {
  await page.goto(`/w/${PERSONAL_WORKSPACE}/knowledge/new?compose`);
  await expect(composer(page).getByLabel("Title", { exact: true })).toBeFocused(ROUND_TRIP);

  const title = unique("Focus H1");
  const url = await createNote(page, title, `# ${title}\n\nbody`);
  const surface = await openEditor(page, url);
  // The page's own title (reader typography spec, 2026-12-10, §4): 40/700 from sm up.
  await expect(surface.getByRole('heading', { level: 1 })).toHaveCSS('font-size', '40px');
  await expect(surface.getByRole('heading', { level: 1 })).toHaveCSS('font-weight', '700');
  await expect(surface).not.toBeFocused();
  await surface.getByRole("heading", { level: 1 }).click({ position: { x: 1, y: 10 } });
  await page.keyboard.type("X");
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue(`# X${title}\n\nbody\n`);
});

test("a document opens rendered, and its Markdown is shown untouched", async ({ page }) => {
  const markdown = "# Shown\n\nSome **bold** words\n\n* star item\n";
  const url = await createNote(page, unique("Shown"), markdown);
  const surface = await openEditor(page, url);
  await expect(surface.locator("strong")).toHaveText("bold");

  const source = await showMarkdown(composer(page));
  // Opening rewrites nothing, not even the * list the editor would write as -.
  await expect(source).toHaveValue(markdown);

  await composer(page).getByRole("button", { name: /^Markdown( source)?$/ }).click();
  await expect(surface).toBeVisible();
  await expect(surface.locator("strong")).toHaveText("bold");
});

test("selecting text shows the toolbar, and Bold writes ** into the Markdown", async ({ page }) => {
  const url = await createNote(page, unique("Toolbar"), "hello world\n");
  const surface = await openEditor(page, url);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toBeHidden();

  // Let ProseMirror select the paragraph in one gesture. A scripted selectText immediately
  // after a click can be undone when the browser delivers that click's selectionchange.
  await surface.locator("p").click({ clickCount: 3 });
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("hello world");
  await expect(toolbar).toBeVisible(ROUND_TRIP);
  const box = await toolbar.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);

  await toolbar.getByRole("button", { name: "Bold" }).click();
  // Formatting stays on the canonical document page.
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await expect(surface.locator("strong")).toHaveText("hello world");
  await expect(toolbar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue("**hello world**\n");
});

test("the toolbar works from the keyboard: select, Tab into it, through Turn into, press Bold", async ({ page }) => {
  const url = await createNote(page, unique("Toolbar Keys"), "hello world\n");
  const surface = await openEditor(page, url);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  const bold = toolbar.getByRole("button", { name: "Bold" });
  // Start editing explicitly; opening an inline document does not move focus.
  await surface.click();
  // Keys at a hand's pace. A script presses them 4ms apart, under the 20-50ms in which ProseMirror
  // puts its own selection back after a key (prosemirror-view's focus and arrow-key timers) when
  // it has not yet read the browser's: the next key then moves from the old place, and CI once
  // bolded "wor" or "w". 40ms apart is about the pace of a held key repeating (~33ms).
  const press = async (key: string) => { await page.keyboard.press(key); await page.waitForTimeout(40); };
  await press("ControlOrMeta+a");
  await press("ArrowLeft");
  for (let letter = 0; letter < "hello ".length; letter += 1) await press("ArrowRight");
  for (let letter = 0; letter < "world".length; letter += 1) await press("Shift+ArrowRight");
  await expect(toolbar).toBeVisible(ROUND_TRIP);

  // The toolbar follows the editor in the tab order, and focus moving into it keeps it open. Its first control is
  // Turn into (2026-11-21 list-commands spec, decision 5); as one tab stop, arrows move through it (2026-12-06).
  const turnInto = toolbar.getByRole("button", { name: "Turn into, Text" });
  await page.keyboard.press("Tab");
  await expect(turnInto).toBeFocused();
  await expect(toolbar).toBeVisible();
  // Enter opens Turn into on its first enabled entry; Escape closes it and goes back to the text, selection kept.
  await page.keyboard.press("Enter");
  await expect(toolbar.getByRole("menu", { name: "Turn into" })).toBeVisible();
  await expect(toolbar.getByRole("menuitemradio", { name: "Heading 1", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toolbar.getByRole("menu", { name: "Turn into" })).toBeHidden();
  await expect(surface).toBeFocused();
  await expect(toolbar).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await page.keyboard.press("Tab");
  await expect(turnInto).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(bold).toBeFocused();
  await page.keyboard.press("Enter");

  // Enter presses the toolbar button without navigating.
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await expect(surface.locator("strong")).toHaveText("world");
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  // Pressing a button hands focus back to the editor, selection kept.
  await expect(surface).toBeFocused();
  await expect(toolbar).toBeVisible();
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue("hello **world**\n");
});

test("the toolbar adds a link from an address typed into it", async ({ page }) => {
  const url = await createNote(page, unique("Link"), "hello world\n");
  const surface = await openEditor(page, url);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await surface.locator("p").click({ clickCount: 3 });
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole("button", { name: "Link" }).click();
  const address = toolbar.getByLabel("Link address");
  await expect(address).toBeFocused();
  await address.fill("https://example.com");
  await address.press("Enter");

  // Enter applies the link without leaving the document.
  await expect(page).toHaveURL(new RegExp(`${url}$`));
  await expect(surface.locator('a[href="https://example.com"]')).toHaveText("hello world");
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue("[hello world](https://example.com)\n");
});

test("a javascript: link is not a live link in the editor, and the document keeps what was written", async ({ page }) => {
  // Milkdown sanitises an anchor's href when it draws the link; the editor's
  // ⌘-click reads that rendered href. This pins the sanitising to the locked version.
  const markdown = "[click](javascript:alert(1)) and [ok](https://example.com)\n";
  const url = await createNote(page, unique("Unsafe Link"), markdown);
  const surface = await openEditor(page, url);
  await expect(surface.locator("a", { hasText: "click" })).not.toHaveAttribute("href", /javascript/i);
  await expect(surface.locator("a", { hasText: "ok" })).toHaveAttribute("href", "https://example.com");
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue(markdown);
});

test("the toolbar goes away when focus leaves the editor", async ({ page }) => {
  const url = await createNote(page, unique("Blur"), "hello world\n");
  const surface = await openEditor(page, url);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await surface.locator("p").click({ clickCount: 3 });
  await expect(toolbar).toBeVisible(ROUND_TRIP);
  await composer(page).getByLabel("Title", { exact: true }).click();
  await expect(toolbar).toBeHidden();
});

test("Turn into wraps a paragraph into a list and turns it back into text", async ({ page }) => {
  const url = await createNote(page, unique("List Toggle"), "item\n");
  const surface = await openEditor(page, url);
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await surface.locator("p").click({ clickCount: 3 });
  // The list buttons became entries of the toolbar's Turn into menu (2026-11-21 list-commands spec, decision 5).
  await toolbar.getByRole("button", { name: /^Turn into/ }).click();
  await toolbar.getByRole("menuitemradio", { name: "Bulleted list" }).click();
  await expect(surface.getByRole("listitem")).toHaveCount(1);
  await expect(toolbar.getByRole("button", { name: "Turn into, Bulleted list" })).toBeVisible();
  let source = await showMarkdown(composer(page));
  await expect(source).toHaveValue("- item\n");

  await composer(page).getByRole("button", { name: /^Markdown( source)?$/ }).click();
  // Leaving source returns the caret to the editor (2026-12-06); select once that has happened.
  await expect(surface).toBeFocused();
  await surface.locator("li p").selectText();
  await toolbar.getByRole("button", { name: /^Turn into/ }).click();
  await toolbar.getByRole("menuitemradio", { name: "Text" }).click();
  await expect(surface.getByRole("listitem")).toHaveCount(0);
  source = await showMarkdown(composer(page));
  await expect(source).toHaveValue("item\n");
});

test("changes made in the Markdown show when switching back", async ({ page }) => {
  const url = await createNote(page, unique("Back"), "old\n");
  const surface = await openEditor(page, url);
  const source = await showMarkdown(composer(page));
  await source.fill("# Changed heading\n\nnew body\n");
  await composer(page).getByRole("button", { name: /^Markdown( source)?$/ }).click();
  await expect(surface.getByRole("heading", { level: 1 })).toHaveText("Changed heading");
  await expect(surface).toContainText("new body");
});

test("⌘/ switches between the rendered editor and the Markdown", async ({ page }) => {
  const url = await createNote(page, unique("Shortcut"), "text\n");
  const surface = await openEditor(page, url);
  await surface.press("ControlOrMeta+/");
  const source = composer(page).getByLabel("Markdown", { exact: true });
  await expect(source).toBeVisible();
  await source.press("ControlOrMeta+/");
  await expect(surface).toBeVisible();
});

test("Markdown the editor makes nothing of stays in the source, with the reason shown", async ({ page }) => {
  const url = await createNote(page, unique("Unparsed"), "body\n");
  await openEditor(page, url);
  const source = await showMarkdown(composer(page));
  // A lone link reference definition: the editor has no node for it, so it would come out empty.
  await source.fill("[a]: https://example.com\n");
  const toggle = composer(page).getByRole("button", { name: /^Markdown( source)?$/ });
  await toggle.click();
  await expect(composer(page).getByRole("status").filter({ hasText: "Rendered editing is unavailable. You can continue in Markdown." })).toBeVisible();
  await expect(source).toBeVisible();
  await expect(source).toHaveValue("[a]: https://example.com\n");
  await expect(toggle).toBeDisabled();
});

test("Markdown accepts edits while rendered editor code is still loading", async ({ page }) => {
  const url = await createNote(page, unique("Wait For Editor"), "body\n");
  const release = await holdEditorCode(page);
  await page.goto(`${url}/edit`, HELD);
  const toggle = composer(page).getByRole("button", { name: /^Markdown( source)?$/ });
  await expect(toggle).toBeEnabled(ROUND_TRIP);
  await toggle.click();
  const source = composer(page).getByLabel("Markdown", { exact: true });
  await expect(source).toBeVisible();
  await expect(source).toBeEditable();
  await source.fill("typed while loading\n");
  release();
  await expect(page.locator(".ProseMirror")).toHaveAttribute("contenteditable", "false", ROUND_TRIP);
  await expect(source).toHaveValue("typed while loading\n");
  await toggle.click();
  await expect(page.getByRole("textbox", { name: "Content" })).toHaveText("typed while loading");
});

test("the editor arriving does not take the caret from a field the person moved to", async ({ page }) => {
  const url = await createNote(page, unique("Keep Focus"), "body\n");
  const release = await holdEditorCode(page);
  await page.goto(`${url}/edit`, HELD);
  const toggle = composer(page).getByRole("button", { name: /^Markdown( source)?$/ });
  await expect(toggle).toBeEnabled(ROUND_TRIP);
  await toggle.click();
  const titleField = composer(page).getByLabel("Title", { exact: true });
  await titleField.click();
  // The field is 32px now, so a centre click lands inside the title rather
  // than past it. Put the caret at the end explicitly; the point of this test
  // is that the arriving editor does not take focus, not where a click lands.
  await titleField.evaluate((el) => { const input = el as HTMLInputElement; input.setSelectionRange(input.value.length, input.value.length); });
  await page.keyboard.type(" more");
  release();
  await expect(page.locator(".ProseMirror")).toHaveAttribute("contenteditable", "false", ROUND_TRIP);
  // A steal would come right after the editor is built; keep watching for a while.
  for (let check = 0; check < 5; check += 1) {
    await expect(titleField).toBeFocused();
    await page.waitForTimeout(100);
  }
  await expect(titleField).toHaveValue(/ more$/);
});

test("an editor whose code cannot load leaves the Markdown in charge", async ({ page }) => {
  const url = await createNote(page, unique("No Editor Code"), "body\n");
  await page.route(EDITOR_CODE, (route) => route.abort());
  await page.goto(`${url}/edit`);
  await expect(composer(page).getByRole("status").filter({ hasText: "Rendered editing is unavailable. You can continue in Markdown." })).toBeVisible(ROUND_TRIP);
  const source = composer(page).getByLabel("Markdown", { exact: true });
  await expect(source).toBeEditable();
  await source.fill("still editable");
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await page.reload();
  await expect(source).toHaveValue("still editable", ROUND_TRIP);
});

test("an image the reader would refuse is not loaded by the editor either", async ({ page }) => {
  const markdown = "![x](https://evil.example/a.png)\n\nbody\n";
  const requested: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname === "evil.example") requested.push(request.url());
  });
  const url = await createNote(page, unique("Image"), markdown);
  const surface = await openEditor(page, url);
  // The image is there, with its address only where no browser loads it.
  const image = surface.locator('img[data-kh-src="https://evil.example/a.png"]');
  await expect(image).toHaveCount(1);
  await expect(image).not.toHaveAttribute("src", /./);
  expect(requested).toEqual([]);
  // The document still holds the address; only the element lost it.
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue(markdown);
});

test("deleting the opening H1 brings back the title field, filled with it", async ({ page }) => {
  const title = unique("Carry");
  const url = await createNote(page, title, `# ${title}\n\nbody`);
  await openEditor(page, url);
  const source = await showMarkdown(composer(page));
  // Change the H1 away from the stored title first, so a no-op carryTitle
  // (one that just leaves the stored title alone) cannot pass this test.
  const changedHeading = unique("Carry Changed");
  await source.fill(`# ${changedHeading}\n\nbody`);
  await expect(composer(page).getByLabel("Title", { exact: true })).toHaveCount(0);

  await source.fill("body");
  await expect(composer(page).getByLabel("Title", { exact: true })).toHaveValue(changedHeading);
});

test("a frontmatter title survives editing the H1", async ({ page }) => {
  const title = unique("Frontmatter Title");
  await page.goto(`/w/${PERSONAL_WORKSPACE}/knowledge/new?compose`);
  // Enabled once hydrated and authorized.
  await expect(page.locator('input[type="file"][accept*=".md"]')).toBeEnabled(ROUND_TRIP);
  await page.setInputFiles('input[type="file"][accept*=".md"]', {
    name: "fm.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(`---\ntitle: ${title}\n---\n\n# A different heading\n\ntext\n`, "utf8"),
  });
  await expect(page).not.toHaveURL(/\/new(?:\?.*)?$/, ROUND_TRIP);

  const surface = await openEditor(page, page.url());
  await expect(composer(page).getByLabel("Title", { exact: true })).toHaveValue(title);
  // The body opens with its own H1, so the editor shows that one heading, as the reader does.
  await expect(surface.getByRole("heading", { level: 1 })).toHaveCount(1);
  const source = await showMarkdown(composer(page));
  await source.fill("# Another heading entirely\n\ntext");
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await page.reload();
  await expect(surface.getByRole("heading", { name: "Another heading entirely" })).toBeVisible(ROUND_TRIP);
  await expect(composer(page).getByLabel("Title", { exact: true })).toHaveValue(title);
});

test("the Markdown text re-fits its height when the column rewraps", async ({ page }) => {
  const url = await createNote(page, unique("Rewrap"), "word ".repeat(400));
  await openEditor(page, url);
  const body = await showMarkdown(composer(page));
  const fits = () => body.evaluate((element: HTMLTextAreaElement) => element.scrollHeight <= element.clientHeight + 1);
  expect(await fits()).toBe(true);
  // Narrower column, more lines: without a re-fit the tail is clipped behind overflow-hidden.
  await page.setViewportSize({ width: 480, height: 800 });
  await expect.poll(fits).toBe(true);
});

// Live code block spec, decision 9: a new note's code block is the document page's — the corner, the typed language and the colour.
test("a new note's code block has the corner and is coloured once it names a language", async ({ page }) => {
  await page.goto(`/w/${PERSONAL_WORKSPACE}/knowledge/new?compose`);
  const surface = composer(page).getByRole("textbox", { name: "Content" });
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.click();
  await page.keyboard.type("/code");
  await page.getByRole("option", { name: /^Code/ }).click();
  await page.keyboard.type("const a = 1;");
  const language = surface.getByRole("combobox", { name: "Language" });
  await expect(language).toHaveValue("Plain text", ROUND_TRIP);
  await expect(surface.getByRole("button", { name: "Copy code" })).toBeVisible();
  await language.fill("js");
  await language.press("Enter");
  await expect(surface.locator("pre code .hljs-keyword").first()).toHaveText("const");
  // Enter returned to the code: what is typed next lands in it.
  await page.keyboard.type(" // ok");
  const source = await showMarkdown(composer(page));
  await expect(source).toHaveValue(/```js\nconst a = 1; \/\/ ok\n```/);
});

test.describe("a touch phone in the draft composer", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 844 } });

  test("keeps the path and all actions reachable above a wrapping, single-line title", async ({ page }) => {
    await page.goto(`/w/${PERSONAL_WORKSPACE}/knowledge/new?compose`);
    const form = composer(page);
    const title = form.getByRole("textbox", { name: "Title", exact: true });
    const body = form.getByRole("textbox", { name: "Content", exact: true });
    const path = form.getByRole("navigation", { name: "Breadcrumb" });
    const submit = form.getByRole("button", { name: "Create document", exact: true });
    await expect(body).toBeEditable(ROUND_TRIP);
    await title.focus();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "會", selectionStart: 1, selectionEnd: 1 });
    await expect(title).toHaveValue("會");
    await title.dispatchEvent("keydown", { key: "Enter", code: "Enter", keyCode: 229, isComposing: true, bubbles: true });
    await expect(title).toBeFocused();
    await cdp.send("Input.insertText", { text: "會議" });
    await expect(title).toHaveValue("會議");
    await cdp.detach();

    const name = unique("一月例會筆記 跨部門工作時程與春節值班交接事項");
    await title.fill(name.replace(" ", "\n"));
    await expect(title).toHaveValue(name);
    for (const width of [320, 368, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const crumb = (await path.boundingBox())!;
      await expect(path).toBeInViewport({ ratio: 1 });
      await expect(path.getByText("New document", { exact: true })).toBeVisible();
      await path.getByRole("link", { name: "My Space" }).click({ trial: true });
      expect(await submit.innerText()).toBe(width === 320 ? "Create" : "Create document");
      const button = (name: string) => form.getByRole("button", { name, exact: true });
      const controls = [button("Markdown"), button("Cancel"), submit, button("Document actions")];
      const first = (await controls[0].boundingBox())!;
      let right = 0;
      for (const action of controls) {
        const rect = (await action.boundingBox())!;
        expect(rect.y).toBeGreaterThanOrEqual(crumb.y + crumb.height);
        expect(rect.y + rect.height / 2).toBeCloseTo(first.y + first.height / 2, 0);
        expect(rect.x).toBeGreaterThanOrEqual(right);
        right = rect.x + rect.width;
        await action.click({ trial: true });
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      expect(await title.evaluate(field => field.scrollWidth <= field.clientWidth + 1 && field.scrollHeight <= field.clientHeight + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await title.focus();
    await title.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(0, 0));
    await title.press("ArrowDown");
    await expect(title).toBeFocused();
    await title.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
    await title.press("ArrowDown");
    await expect(body).toBeFocused();
    await body.fill("確認年前排班與代理人。");
    await submit.click();
    await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]+\/[0-9a-f-]+$/, ROUND_TRIP);
    await page.reload();
    await expect(title).toHaveValue(name, ROUND_TRIP);
  });

  test("moves to visible content from a very tall title without native field sizing", async ({ page }) => {
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (name: string, value?: string) => name === "field-sizing" ? false
        : value === undefined ? supports(name) : supports(name, value);
    });
    await page.goto(`/w/${PERSONAL_WORKSPACE}/knowledge/new?compose`);
    await page.addStyleTag({ content: "textarea { field-sizing: fixed !important }" });
    const form = composer(page);
    const body = form.getByRole("textbox", { name: "Content", exact: true });
    await expect(body).toBeEditable(ROUND_TRIP);
    const title = form.getByRole("textbox", { name: "Title", exact: true });
    await title.fill("會議".repeat(100));
    await title.evaluate((field: HTMLTextAreaElement) => {
      field.setSelectionRange(0, 0);
      field.closest('[aria-label="Document content"]')!.scrollTop = 0;
    });
    expect(await title.evaluate(field => field.clientHeight > innerHeight && field.scrollHeight <= field.clientHeight + 1)).toBe(true);
    await title.press("Enter");
    await expect(body).toBeFocused();
    await expect(body.locator("p").first()).toBeInViewport();
    await form.getByRole("button", { name: "Create document", exact: true }).click();
    await expect(page).toHaveURL(/\/knowledge\/[0-9a-f-]+\/[0-9a-f-]+$/, ROUND_TRIP);
  });
});
