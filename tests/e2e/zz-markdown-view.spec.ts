import { expect, test, type Locator, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

test.use({ viewport: { width: 1440, height: 900 } });

async function openNote(page: Page, markdown: string) {
  const workspace = await personalWorkspaceId(page);
  const response = await page.request.post(`/api/workspaces/${workspace}/documents`, {
    data: { title: "Markdown view", markdown },
  });
  expect(response.ok()).toBe(true);
  const note = await response.json();
  await page.goto(mySpacePaths(workspace).document(note));
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable({ timeout: 15_000 });
  await expect(page.locator("main [data-review-ready]")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  return {
    editor, documentId: note.documentId as string,
    toggle: page.getByRole("button", { name: "Markdown source", exact: true }),
    source: page.getByRole("textbox", { name: "Markdown", exact: true }),
  };
}

async function addComment(page: Page, editor: Locator) {
  await editor.locator("p").first().hover();
  const comment = page.getByRole("button", { name: /^Comment on paragraph:/ }).first();
  await expect(comment).toHaveCSS("opacity", "1");
  await comment.click();
  await page.getByRole("textbox", { name: "Add comment", exact: true }).fill("Add a map?");
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Document comments" })).toContainText("Add a map?");
}

test("Markdown view keeps the toolbar still, including an open comment count", async ({ page }) => {
  const { editor, toggle, source } = await openNote(page, "A paragraph to discuss.");
  await addComment(page, editor);
  const header = page.locator("main .kh-document-toolbar");
  const comments = header.locator('[aria-controls="owner-document-discussions"]');
  const rail = page.getByRole("complementary", { name: "Document comments" });
  await expect(comments).toHaveText("1");
  await expect(rail).toBeVisible();
  const controls = () => header.locator('nav, [data-autosave-dot], button[aria-label="Markdown source"], button[aria-label="Share link…"]').evaluateAll(
    nodes => nodes.map(node => { const { x, y } = node.getBoundingClientRect(); return [x, y]; }),
  );
  const before = await controls();
  expect(before).toHaveLength(4);
  await toggle.click();
  await expect(source).toBeFocused();
  await expect(rail).toBeHidden();
  expect(await controls()).toEqual(before);
  await expect(comments).toBeDisabled();
  await expect(comments).toHaveAttribute("aria-expanded", "false");
  await expect(comments).toHaveText("1");
  await toggle.click();
  await expect(comments).toBeEnabled();
  await expect(rail).toBeVisible();
  expect(await controls()).toEqual(before);
});

// Every source line fits without wrapping. Blank lines and heading margins make the two
// layouts different enough that copying a scroll offset cannot keep the right passage.
const longNote = Array.from({ length: 90 }, (_, index) => `## Part ${index}\n\nParagraph ${index}.`).join("\n\n");
function sourceLineY(field: Locator, text: string) {
  return field.evaluate((node: HTMLTextAreaElement, text) => {
    const index = node.value.indexOf(text);
    if (index < 0) throw new Error("Missing passage " + text);
    const line = node.value.slice(0, index).split("\n").length - 1;
    const style = getComputedStyle(node);
    return node.getBoundingClientRect().top + node.clientTop + parseFloat(style.paddingTop) + line * parseFloat(style.lineHeight) - node.scrollTop;
  }, text);
}

const top = (line: Locator) => line.evaluate(node => node.getBoundingClientRect().top);
const afterPaint = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test("Markdown view follows the passage being read in both directions, even away from the caret", async ({ page }) => {
  const { editor, toggle, source } = await openNote(page, longNote);
  // A previous heading link must not pull the reader back on every switch.
  await page.evaluate(() => { window.location.hash = "part-16"; });
  await expect(editor.getByText("Part 16", { exact: true })).toBeInViewport();
  const first = editor.getByText("Paragraph 32.", { exact: true });
  await first.evaluate(node => node.scrollIntoView({ block: "center" }));
  await afterPaint(page);
  const y = await top(first);
  await toggle.click();
  await expect(source).toBeFocused();
  await afterPaint(page);
  expect(Math.abs(await sourceLineY(source, "Paragraph 32.") - y)).toBeLessThan(36);

  // A scroll without a keystroke must win over both the old selection and the saved reading position.
  const other = "Paragraph 59.";
  const delta = await sourceLineY(source, other) - y;
  await page.locator("main .kh-document-pane").evaluate((pane, delta) => pane.scrollTop += delta, delta);
  await afterPaint(page);
  await page.keyboard.press("ControlOrMeta+/");
  await expect(editor).toBeFocused();
  await afterPaint(page);
  expect(Math.abs(await top(editor.getByText(other, { exact: true })) - y)).toBeLessThan(36);
});

test("Markdown view preserves a visible caret and the edited line's position", async ({ page }) => {
  const { editor, source, toggle } = await openNote(page, longNote);
  const line = editor.getByText("Paragraph 44.", { exact: true });
  await line.evaluate(node => node.scrollIntoView({ block: "center" }));
  await line.click();
  await page.keyboard.press("End");
  const y = await top(line);
  await toggle.click();
  await expect(source).toBeFocused();
  await afterPaint(page);
  expect(Math.abs(await sourceLineY(source, "Paragraph 44.") - y)).toBeLessThan(16);
  await page.keyboard.insertText(" Extra.");
  await afterPaint(page);
  expect(Math.abs(await sourceLineY(source, "Paragraph 44. Extra.") - y)).toBeLessThan(16);
  await toggle.click();
  await expect(editor).toBeFocused();
  await afterPaint(page);
  expect(Math.abs(await top(editor.getByText("Paragraph 44. Extra.", { exact: true })) - y)).toBeLessThan(16);
  await page.keyboard.insertText(" More.");
  await expect(editor).toContainText("Paragraph 44. Extra. More.");
});

test("Markdown view keeps a long draft in place in the new note composer", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(mySpacePaths(workspace).newDocument + "?compose");
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable({ timeout: 15_000 });
  const toggle = page.getByRole("button", { name: "Markdown", exact: true });
  const source = page.getByRole("textbox", { name: "Markdown", exact: true });
  await toggle.click();
  await source.fill(longNote);
  await afterPaint(page);
  const text = "Paragraph 56.";
  const delta = await sourceLineY(source, text) - 450;
  await page.locator("main .kh-document-pane").evaluate((pane, delta) => pane.scrollTop += delta, delta);
  await toggle.click();
  await expect(editor).toBeVisible();
  await afterPaint(page);
  const y = await top(editor.getByText(text, { exact: true }));
  expect(Math.abs(y - 450)).toBeLessThan(36);
  await expect(editor).toBeFocused();
  await toggle.click();
  await expect(source).toBeFocused();
  await afterPaint(page);
  expect(Math.abs(await sourceLineY(source, text) - y)).toBeLessThan(36);
});

test("Markdown view keeps the Focus toolbar in place while hiding an open comments rail", async ({ page }) => {
  const { source, toggle } = await openNote(page, "Discuss this.");
  await page.getByRole("button", { name: /^Show comments/ }).click();
  await page.keyboard.press("Control+Shift+f");
  const exit = page.getByRole("button", { name: "Exit focus mode" });
  await expect(exit).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Document comments" })).toBeVisible();
  await toggle.evaluate(el => Promise.allSettled(el.closest(".kh-reading-column")!.getAnimations().map(a => a.finished)));
  const before = await toggle.boundingBox();
  await toggle.click();
  await expect(source).toBeFocused();
  expect(await toggle.boundingBox()).toEqual(before);
});

test("Markdown view respects a Focus line spacing change that affects only rendered text", async ({ page }) => {
  const { editor, source, toggle } = await openNote(page, longNote);
  await page.keyboard.press("Control+Shift+f");
  const settings = page.getByRole("button", { name: "Focus settings" });
  await expect(settings).toBeVisible();
  const target = editor.getByText("Paragraph 60.", { exact: true });
  await target.evaluate(el => el.scrollIntoView({ block: "center" }));
  await toggle.click();
  await expect(source).toBeFocused();
  await settings.click();
  await page.getByRole("menuitemcheckbox", { name: "Relaxed spacing" }).click();
  await page.keyboard.press("Escape");
  const visible = await sourceLineY(source, "Paragraph 60.");
  await toggle.click();
  await expect(editor).toBeFocused();
  await afterPaint(page);
  expect(Math.abs(await top(target) - visible)).toBeLessThan(36);
});

test("Markdown view can be toggled repeatedly at the end of a document without losing the last line", async ({ page }) => {
  const { editor, source, toggle } = await openNote(page, longNote);
  const pane = page.getByRole("region", { name: "Document content", exact: true });
  await pane.evaluate(element => element.scrollTop = element.scrollHeight);
  const end = editor.getByText("Paragraph 89.", { exact: true });
  const y = await top(end);
  for (let turn = 0; turn < 2; turn++) {
    await toggle.click();
    await expect(source).toBeFocused();
    await afterPaint(page);
    expect(await sourceLineY(source, "Paragraph 89.")).toBeLessThan(900);
    await toggle.click();
    await expect(editor).toBeFocused();
    await afterPaint(page);
    expect(Math.abs(await top(end) - y)).toBeLessThan(2);
  }
});

for (const start of ["top", "middle"]) {
  test(`Markdown view follows a click-only caret move at the ${start}, even across collapsed blank lines`, async ({ page }) => {
    const above = start === "top" ? "" : longNote + "\n\n";
    const body = above + "First stop." + "\n".repeat(64) + "Second stop.\n\n" + longNote;
    const { editor, toggle, source } = await openNote(page, body);
    const first = editor.getByText("First stop.", { exact: true });
    if (start === "middle") await first.evaluate(node => node.scrollIntoView({ block: "center" }));
    await first.click();
    const pane = page.getByRole("region", { name: "Document content", exact: true });
    const scroll = await pane.evaluate(el => el.scrollTop);
    await toggle.click();
    await expect(source).toBeFocused();
    await toggle.click();
    await expect(editor).toBeFocused();
    const second = editor.getByText("Second stop.", { exact: true });
    await second.click();
    expect(await pane.evaluate(el => el.scrollTop)).toBe(scroll);
    const y = await top(second);
    await toggle.click();
    await expect(source).toBeFocused();
    await afterPaint(page);
    expect(Math.abs(await sourceLineY(source, "Second stop.") - y)).toBeLessThan(16);
  });
}

test("Markdown view leaves replies unread until the active thread is visible again", async ({ page }) => {
  const { editor, toggle, source, documentId } = await openNote(page, "Discuss this.");
  await addComment(page, editor);
  const threadId = await page.locator("[data-review-thread]").filter({ visible: true }).first().getAttribute("data-review-thread");
  await toggle.click();
  await expect(source).toBeFocused();
  let reads = 0;
  // Deliver the active thread's notification while its panel is hidden.
  await page.route("**/api/review-notifications/unread-threads", route => route.fulfill({
    json: { threads: reads ? [] : [{ documentId, threadId }] },
  }));
  await page.route("**/api/review-notifications/mark-read", route => {
    reads++;
    return route.fulfill({ json: {} });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("kh:notification-changed")));
  const comments = page.locator('main [aria-controls="owner-document-discussions"]');
  await expect(comments).toContainText("1 new");
  await afterPaint(page);
  expect(reads).toBe(0);
  await expect(comments).toHaveAccessibleName(/1 unread/);
  await toggle.click();
  await expect(page.getByRole("complementary", { name: "Document comments" })).toBeVisible();
  await expect.poll(() => reads).toBe(1);
  await expect(comments).not.toContainText("1 new");
});

test("Markdown view measures wrapped lines at their final width when the open comments rail hides", async ({ page }) => {
  const paragraphs = Array.from({ length: 120 }, (_, i) => `${i} ${"Run ".repeat(21 + i % 7)}end`);
  const { editor, toggle, source } = await openNote(page, paragraphs.join("\n\n"));
  await page.getByRole("button", { name: /^Show comments/ }).click();
  await expect(page.getByRole("complementary", { name: "Document comments" })).toBeVisible();
  const target = editor.getByText(paragraphs[75], { exact: true });
  await target.evaluate(el => el.scrollIntoView({ block: "center" }));
  await target.click({ position: { x: 3, y: 10 } });
  const y = await top(target);
  await toggle.click();
  await expect(source).toBeFocused();
  // A textarea with just the preceding text gives the line height including all soft wraps.
  const line = await source.evaluate(async (field: HTMLTextAreaElement, text) => {
    const column = field.closest(".kh-reading-column")!;
    await Promise.allSettled(column.getAnimations().map(a => a.finished));
    const prefix = field.cloneNode() as HTMLTextAreaElement;
    prefix.value = field.value.slice(0, field.value.indexOf(text)) + "X";
    Object.assign(prefix.style, { position: "absolute", visibility: "hidden", width: field.offsetWidth + "px", height: "0" });
    field.after(prefix);
    const style = getComputedStyle(prefix);
    const y = field.getBoundingClientRect().top + field.clientTop + prefix.scrollHeight - parseFloat(style.paddingBottom) - parseFloat(style.lineHeight);
    prefix.remove();
    return y;
  }, paragraphs[75]);
  expect(Math.abs(line - y)).toBeLessThan(16);
});

for (const [layout, words] of [["both views", "Word ".repeat(22)], ["only the rendered view", "WWW ".repeat(20)]]) {
  test(`Markdown view follows the passage when Full width rewraps ${layout}`, async ({ page }) => {
    await page.setViewportSize({ width: 2200, height: 900 });
    const paragraphs = Array.from({ length: 110 }, (_, i) => `${i} ${words}end`);
    const { editor, toggle, source } = await openNote(page, paragraphs.join("\n\n"));
    const target = editor.getByText(paragraphs[31], { exact: true });
    await target.evaluate(node => node.scrollIntoView({ block: "center" }));
    await toggle.click();
    await expect(source).toBeFocused();
    await page.getByRole("button", { name: "Document actions" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Full width" }).click();
    await expect.poll(() => source.evaluate(el => el.clientWidth)).toBeGreaterThan(1200);
    await afterPaint(page);
    // At full width each paragraph fits on one line with a blank line in between.
    const first = await sourceLineY(source, paragraphs[0]);
    const step = await sourceLineY(source, paragraphs[1]) - first;
    const index = Math.round((450 - first) / step);
    const visible = await sourceLineY(source, paragraphs[index]);
    await toggle.click();
    await expect(editor).toBeFocused();
    await afterPaint(page);
    expect(Math.abs(await top(editor.getByText(paragraphs[index], { exact: true })) - visible)).toBeLessThan(36);
  });
}
