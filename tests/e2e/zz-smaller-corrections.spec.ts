import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

/** The smaller corrections (2026-12-27-operation-gaps-design.md, part 4). */
const ROUND_TRIP = { timeout: 15_000 };
const unique = (name: string) => `${name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function create(page: Page, title: string, markdown = "", parentId?: string) {
  const workspaceId = await mySpace(page);
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown, parentId } });
  expect(response.ok()).toBe(true);
  const { sourceId, documentId } = (await response.json()) as { sourceId: string; documentId: string };
  return { workspaceId, sourceId, documentId, href: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}
const body = (page: Page) => page.getByRole("textbox", { name: "Content", exact: true });
const saved = (page: Page) => expect(page.locator("main [data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
const markdownOf = async (page: Page, documentId: string) =>
  ((await (await page.request.get(`/api/documents/${documentId}/peek?brief`)).json()) as { markdown: string }).markdown;

test("an archived page gives way to the page beside it, and Undo leads back", async ({ page }) => {
  const [, middle, after] = [await create(page, unique("Before")), await create(page, unique("Middle")), await create(page, unique("After"))];
  await page.goto(middle.href);
  await expect(body(page)).toBeEditable(ROUND_TRIP);
  await page.getByRole("button", { name: "Document actions" }).click();
  await page.getByRole("menuitem", { name: "Archive document" }).click();
  await expect(page).toHaveURL(after.href, ROUND_TRIP);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(page).toHaveURL(middle.href, ROUND_TRIP);
});

test("the keys of a Chinese keyboard open the block list and the page list, and what is picked is saved as it is", async ({ page }) => {
  const target = unique("Leave policy");
  await create(page, target);
  const { documentId, href } = await create(page, unique("Written"), "Settled.");
  await page.goto(href);
  await expect(body(page)).toBeEditable(ROUND_TRIP);
  await body(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("／h2");
  await expect(page.getByRole("listbox", { name: "Block commands" })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type(`Links`);
  await page.keyboard.press("Enter");
  await page.keyboard.type(`「「${target}`);
  await expect(page.locator(".kh-wikilink-suggest [role=option]").first()).toContainText(target, ROUND_TRIP);
  await page.keyboard.press("Enter");
  await saved(page);
  expect((await markdownOf(page, documentId)).trim()).toBe(`Settled.\n\n## Links\n\n[[${target}]]`);
});

test("a cleared title says what the page will be called", async ({ page }) => {
  const { href } = await create(page, unique("Named"), "Settled.");
  await page.goto(href);
  await expect(body(page)).toBeEditable(ROUND_TRIP);
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("");
  await expect(title).toHaveAttribute("placeholder", "Untitled");
});

test("a phrase between quotation marks is searched as one", async ({ page }) => {
  const mark = Math.random().toString(36).slice(2, 8);
  const [together, apart] = [unique("Together"), unique("Apart")];
  const { workspaceId } = await create(page, together, `A rolling ${mark} of pods.`);
  await create(page, apart, `${mark} of a rolling kind.`);
  await page.goto(`/w/${workspaceId}/search?q=${encodeURIComponent(`rolling ${mark}`)}`);
  await expect(page.locator("main").getByRole("link", { name: apart })).toBeVisible(ROUND_TRIP);
  await page.goto(`/w/${workspaceId}/search?q=${encodeURIComponent(`"rolling ${mark}"`)}`);
  await expect(page.locator("main").getByRole("link", { name: together })).toBeVisible(ROUND_TRIP);
  await expect(page.locator("main").getByRole("link", { name: apart })).toHaveCount(0);
});

test("pressing Specific people puts the caret where they are named", async ({ page }) => {
  const { href } = await create(page, unique("Shared"), "Settled.");
  await page.goto(href);
  await page.getByRole("button", { name: "Share link…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Specific people", { exact: true }).first().click();
  await expect(dialog.getByRole("combobox", { name: "People who can open it" })).toBeFocused();
});

test("Create, Back before the note is there, then Create again makes one note", async ({ page }) => {
  const { href, workspaceId } = await create(page, unique("Start"), "Settled.");
  let requests = 0;
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(`**/api/workspaces/${workspaceId}/documents`, async (route) => {
    requests += 1;
    await held;
    await route.continue();
  });
  await page.goto(href);
  await expect(body(page)).toBeEditable(ROUND_TRIP);
  const createNote = () => page.getByRole("complementary", { name: "Knowledge explorer" }).getByRole("link", { name: "Create document" }).click();
  const starter = page.getByRole("textbox", { name: "Title", exact: true });
  await createNote();
  await expect(starter).toHaveAttribute("placeholder", "Untitled");
  await expect(page).not.toHaveURL(href);
  await page.goBack();
  await expect(page).toHaveURL(href);
  await createNote();
  await expect(page).not.toHaveURL(href);
  answer();
  await expect(body(page)).toBeEditable(ROUND_TRIP);
  expect(requests).toBe(1);
});

test("what follows the article makes room for the comments beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const target = unique("Cited");
  const { href } = await create(page, target, "Settled.");
  await create(page, unique("Citing"), `See [[${target}]].`);
  await page.goto(href);
  const footer = page.locator("[data-backlinks]");
  await expect(footer).toBeVisible(ROUND_TRIP);
  await expect(footer).toHaveCSS("max-width", "none");
  await page.getByRole("button", { name: "Comments", exact: true, expanded: false }).click();
  await expect(page.locator("[data-review-open][data-review-inline]")).toHaveCount(1);
  await expect(footer).toHaveCSS("max-width", "calc(100% - 320px)");
});
