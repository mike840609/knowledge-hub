import { expect, test, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId as mySpace } from "./fixtures/my-space";
import { chooseOption } from "./fixtures/select-menu";

// Fixes from the interface review, §11 (2026-12-27). Safari on an iPhone zooms the page when a field with text under
// 16px is focused, and leaves it so; a field stood 32px high beside a button of 40; the document's five buttons left
// its name no room; and nothing outside the closed Menu said that the Inbox had something unread.
test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
const ROUND_TRIP = { timeout: 15_000 };

async function note(page: Page, markdown = "Agenda for the week.", title = `On a phone ${crypto.randomUUID().slice(0, 8)}`) {
  const workspaceId = await mySpace(page);
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(created.ok()).toBe(true);
  const { sourceId, documentId } = await created.json() as { sourceId: string; documentId: string };
  return { workspaceId, title, url: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}

/** Every field on show that is under 16px or under a finger's height, by its name. */
const small = (page: Page) => page.locator("input, textarea, select, [role=combobox]").evaluateAll((fields) => fields.flatMap((field) => {
  const box = field.getBoundingClientRect();
  const type = field.getAttribute("type") ?? "";
  if (box.width < 2 || getComputedStyle(field).visibility === "hidden" || field.closest("[aria-hidden=true], [inert]") || ["checkbox", "radio", "file", "hidden"].includes(type)) return [];
  const size = parseFloat(getComputedStyle(field).fontSize);
  // A page's own title and body are text on the page, not a box beside a button.
  const inline = getComputedStyle(field).borderTopWidth === "0px" && field.tagName === "TEXTAREA";
  return size < 16 || (!inline && box.height < 40) ? [`${field.getAttribute("aria-label") ?? field.id ?? field.tagName}: ${size}px, ${Math.round(box.height)}px high`] : [];
}));

test("every field has 16px text and is as high as the buttons beside it", async ({ page }) => {
  const doc = await note(page, "One line.\n\n```ts\nconst a = 1;\n```\n");
  const { base, home } = mySpacePaths(doc.workspaceId);
  const found: Record<string, string[]> = {};
  for (const path of ["/search?q=agenda", "/shares", "/shares?tab=saved", "/shares?tab=discussions", "/updates", "/sources/import", "/agent-context", "/graph", "/tasks", "/inbox", "/profile"]) {
    const answer = await page.goto(`${base}${path}`);
    if (!answer?.ok()) continue;
    await page.locator("main").first().waitFor();
    // What stands folded away on a phone is a field as well.
    for (const summary of await page.locator("main details:not([open]) > summary").all()) if (await summary.isVisible()) await summary.click();
    found[path] = await small(page);
  }

  await page.goto(home);
  await page.getByRole("button", { name: /^Open menu/ }).click();
  await page.getByRole("button", { name: "Filter documents" }).click();
  await expect(page.locator("#tree-filter")).toBeVisible();
  found["the explorer's filter"] = await small(page);
  await page.goto(home);
  await page.getByRole("button", { name: "Quick search" }).filter({ visible: true }).click();
  await expect(page.getByRole("combobox", { name: "Search documents and actions" })).toBeVisible();
  found["the palette"] = await small(page);

  await page.goto(doc.url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
  await expect(page.getByRole("combobox", { name: "Language" })).toBeVisible(ROUND_TRIP);
  found["a document"] = await small(page);
  await page.keyboard.press("ControlOrMeta+/");
  const markdown = page.getByLabel("Markdown", { exact: true });
  await expect(markdown).toBeVisible();
  found["its Markdown"] = await small(page);
  // A field of several lines keeps the height it had.
  expect((await markdown.boundingBox())!.height).toBeGreaterThanOrEqual(192);
  expect(Object.fromEntries(Object.entries(found).filter(([, fields]) => fields.length))).toEqual({});
  expect(Object.keys(found).length).toBeGreaterThan(8);
});

test("a document's header keeps Share, Comments and its menu, which holds the rest", async ({ page }) => {
  const doc = await note(page);
  await page.goto(doc.url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
  const header = page.locator("main .kh-document-toolbar");
  const buttons = header.getByRole("button").filter({ visible: true });
  await expect(header.getByRole("button", { name: /Show comments/ })).toBeVisible();
  const names = await buttons.evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label") ?? element.textContent));
  expect(names.filter((name) => !/more level/.test(name ?? ""))).toEqual(["Share link…", expect.stringMatching(/^Show comments/), "Document actions"]);
  // Room for the document's own name.
  const name = header.locator("[aria-current=page]");
  expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  const actions = header.getByRole("button", { name: "Document actions", exact: true });
  await actions.click();
  const insert = page.getByRole("menuitem", { name: "Insert image", exact: true });
  const chooser = page.waitForEvent("filechooser");
  await insert.click();
  await (await chooser).setFiles([]);
  await expect(insert).toBeHidden();
  await actions.click();
  const share = header.getByRole("button", { name: "Share link…", exact: true });
  const original = await share.boundingBox();
  const source = page.getByRole("menuitemcheckbox", { name: "Markdown source", exact: true });
  await expect(source).toHaveAttribute("aria-checked", "false");
  await source.click();
  await expect(page.getByLabel("Markdown", { exact: true })).toHaveValue("Agenda for the week.");
  expect(await share.boundingBox()).toEqual(original);
  await expect(header.locator('[aria-controls="owner-document-discussions"]')).toBeDisabled();
  await actions.click();
  await expect(source).toHaveAttribute("aria-checked", "true");
  await source.click();
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeVisible(ROUND_TRIP);

  await actions.click();
  await page.getByRole("menuitem", { name: "Details", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Document details" });
  await expect(details).toBeVisible();
  await expect.poll(() => details.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await details.getByRole("button", { name: "Close panel" }).click();
  await expect(details).toHaveCount(0);
  await expect(actions).toBeFocused();

  // Insert image stays in the menu at every width. The other two return to the toolbar.
  await page.setViewportSize({ width: 800, height: 844 });
  await expect(header.getByRole("button", { name: "Insert image", exact: true })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Markdown source", exact: true })).toBeVisible();
  await expect(header.getByRole("button", { name: "Details", exact: true })).toBeVisible();
  await actions.click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Focus mode" })).toBeVisible();
  await expect(source).toBeHidden();
  await expect(insert).toBeEnabled();
  await expect(page.getByRole("menuitem", { name: "Details", exact: true })).toBeHidden();
});

// Emulation has no keyboard. Shrink and pan the visual viewport only, as a phone does.
async function showKeyboard(page: Page) {
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, { height: { value: 260 }, offsetTop: { value: 40 } });
    viewport.dispatchEvent(new Event("resize"));
  });
}

test("share link fields stack at phone widths and creation stays reachable above the keyboard", async ({ page }) => {
  const doc = await note(page, "This week’s plan.", `Planning-${"a".repeat(48)}-${crypto.randomUUID().slice(0, 8)}`);
  await page.goto(doc.url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
  await page.locator("main").getByRole("button", { name: "Share link…" }).tap();
  const dialog = page.getByRole("dialog", { name: `Share link for ${doc.title}`, exact: true });
  const label = dialog.getByRole("textbox", { name: "Label (optional)" });
  const expiry = dialog.getByLabel("Expires after", { exact: true });
  const create = dialog.getByRole("button", { name: "Create share link" });
  await expect(create).toBeEnabled(ROUND_TRIP);

  for (const width of [320, 375, 430, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 844 });
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    const [labelBox, expiryBox, createBox] = await Promise.all([label, expiry, create].map(async field => (await field.boundingBox())!));
    expect(labelBox.width).toBeGreaterThan(width * 0.65);
    expect(labelBox.width).toBeCloseTo(expiryBox.width, 0);
    expect(labelBox.width).toBeCloseTo(createBox.width, 0);
    expect(labelBox.y + labelBox.height).toBeLessThan(expiryBox.y);
    expect(expiryBox.y + expiryBox.height).toBeLessThan(createBox.y);
  }

  await chooseOption(expiry, "7");
  await expect(dialog).toHaveAccessibleDescription(/forwarded.*expires after 7 days/i);
  await dialog.getByText("Specific people", { exact: true }).tap();
  const people = dialog.getByRole("combobox", { name: "People who can open it" });
  await expect(people).toBeFocused();
  expect((await people.boundingBox())!.width).toBeCloseTo((await label.boundingBox())!.width, 0);
  await expect(expiry).toHaveCount(0);
  await dialog.getByText("Anyone with the link", { exact: true }).tap();
  await label.fill("Weekly planning");

  await showKeyboard(page);
  const box = (await dialog.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(40);
  expect(box.y + box.height).toBeLessThanOrEqual(300);
  await expect(label).toBeInViewport({ ratio: 1 });
  await create.evaluate(node => {
    node.scrollIntoView({ block: "center" });
    window.visualViewport!.dispatchEvent(new Event("scroll"));
  });
  await expect(create).toBeInViewport({ ratio: 1 });
  await create.tap();
  await expect(dialog.locator("[data-share-link]")).toContainText("Weekly planning", ROUND_TRIP);
  await expect(dialog.getByRole("button", { name: "Copy share link" })).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("button", { name: "Done" }).tap();
  await expect(dialog).toBeHidden();
});

test("share link recipient matches stay visible as the keyboard opens and the selection wraps", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const candidates = Array.from({ length: 12 }, (_, index) => ({
    id: crypto.randomUUID(), name: `Reviewer ${index + 1}`, nameEn: null, empId: `R${index + 1}`, orgCode: "Team",
  }));
  await page.route("**/api/share-recipients/candidates?*", route => route.fulfill({ json: { candidates } }));
  await page.goto((await note(page)).url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
  await page.locator("main").getByRole("button", { name: "Share link…" }).tap();
  const dialog = page.getByRole("dialog", { name: /Share link for/ });
  await dialog.getByText("Specific people", { exact: true }).tap();
  const people = dialog.getByRole("combobox", { name: "People who can open it" });
  await people.fill("Reviewer");
  const matches = dialog.getByRole("listbox", { name: "People matching your search" });
  const options = matches.getByRole("option");
  await expect(options).toHaveCount(candidates.length);
  await showKeyboard(page);
  await expect(matches).toBeInViewport({ ratio: 1 });
  await expect(options.first()).toBeInViewport({ ratio: 1 });
  await people.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(options.last()).toBeInViewport({ ratio: 1 });
  await expect(people).toBeInViewport({ ratio: 1 });
  await people.press("Enter");
  await expect(dialog.getByRole("button", { name: "Remove Reviewer 12" })).toBeVisible();
  await expect(matches).toBeHidden();
});

test("in focus mode, which has no menu, both stay in the header", async ({ page }) => {
  await page.goto((await note(page)).url);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeEditable(ROUND_TRIP);
  await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Focus mode" }).click();
  await expect(page.locator("main").getByRole("button", { name: "Exit focus mode" })).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name: "Document actions" })).toHaveCount(0);
  const choose = page.waitForEvent("filechooser");
  await page.locator("main").getByRole("button", { name: "Insert image" }).click();
  await (await choose).setFiles([]);
  await expect(page.locator("main").getByRole("button", { name: "Markdown source", exact: true })).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name: "Details", exact: true })).toBeVisible();
});

test("the Menu button says when the Inbox has something unread", async ({ page }) => {
  let unread = 3;
  await page.route("**/api/review-notifications/unread-count", (route) => route.fulfill({ json: { count: unread } }));
  const { home } = mySpacePaths(await mySpace(page));
  await page.goto(home);
  const menu = page.getByRole("button", { name: "Open menu, 3 unread in Inbox", exact: true });
  await expect(menu).toBeVisible();
  const dot = menu.locator("[data-unread-dot]");
  const [mark, button] = [(await dot.boundingBox())!, (await menu.boundingBox())!];
  expect(mark.width).toBeGreaterThanOrEqual(8);
  // On the button's corner, inside it.
  expect(mark.x + mark.width).toBeLessThanOrEqual(button.x + button.width);
  expect(mark.x).toBeGreaterThan(button.x + button.width / 2);
  expect(mark.y).toBeGreaterThanOrEqual(button.y);
  unread = 0;
  await page.goto(home);
  await expect(page.getByRole("button", { name: "Open menu", exact: true })).toBeVisible();
  await expect(page.locator("[data-unread-dot]")).toHaveCount(0);
});

test("the scrolled phone header switches Markdown view without a trip to the top", async ({ page }) => {
  const doc = await note(page, Array.from({ length: 100 }, (_, i) => `Paragraph ${i}.`).join("\n\n"));
  await page.goto(doc.url);
  const editor = page.getByRole("textbox", { name: "Content", exact: true });
  await expect(editor).toBeEditable(ROUND_TRIP);
  const paragraph = editor.getByText("Paragraph 60.", { exact: true });
  await paragraph.evaluate(el => el.scrollIntoView({ block: "center" }));
  const top = await paragraph.evaluate(el => el.getBoundingClientRect().top);
  const actions = page.locator("[data-workspace-topbar]").getByRole("button", { name: "Document actions" });
  const toggle = page.getByRole("menuitemcheckbox", { name: "Markdown source" });
  await actions.tap();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.tap();
  const source = page.getByRole("textbox", { name: "Markdown", exact: true });
  await expect(toggle).toBeHidden();
  await expect(source).toBeFocused();
  const sourceTop = await source.evaluate((field: HTMLTextAreaElement) => {
    const style = getComputedStyle(field);
    // The short paragraphs fit on one line with a blank line in between.
    return field.getBoundingClientRect().top + field.clientTop + parseFloat(style.paddingTop) +
      60 * 2 * parseFloat(style.lineHeight) - field.scrollTop;
  });
  expect(Math.abs(sourceTop - top)).toBeLessThan(36);
  await actions.tap();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.tap();
  await expect(editor).toBeVisible();
  await expect.poll(async () => Math.abs(await paragraph.evaluate(el => el.getBoundingClientRect().top) - top)).toBeLessThan(2);
});
