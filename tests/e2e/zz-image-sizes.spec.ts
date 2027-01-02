import { expect, test, type Browser, type Locator, type Page } from "./fixtures/test";
import { detailedImage } from "../fixtures/detailed-image";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

// Image storage design §1. Lazy loading, `sizes="auto"` and the choice among candidates are the browser's.
const ROUND_TRIP = { timeout: 15_000 };
const address = (page: Page, name: string) => image(page, name).evaluate(element => {
  const { currentSrc } = element as HTMLImageElement;
  return currentSrc && currentSrc.slice(new URL(currentSrc).origin.length);
});
const image = (page: Page, name: string) => page.locator("main").getByRole("img", { name, exact: true });

/** Loads the image as a reader scrolling to it does. */
async function reached(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect.poll(() => locator.evaluate(element => (element as HTMLImageElement).complete && !!(element as HTMLImageElement).currentSrc), ROUND_TRIP).toBe(true);
}

let note: { workspaceId: string; documentId: string; sourceId: string; share: string; photo: string; narrow: string };

test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL });
  const workspaceId = await personalWorkspaceId(page);
  const upload = async (width: number, height: number) => {
    const response = await page.request.post(`/api/workspaces/${workspaceId}/images`, {
      data: await detailedImage(width, height), headers: { origin: baseURL!, "Content-Type": "image/webp" },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).url as string;
  };
  const [photo, narrow] = [await upload(2200, 1100), await upload(600, 300)];
  const markdown = [
    "First words", `![Photo](${photo})`, `![Quarter](${photo})<!-- kh-image width=25% align=left -->`, `![Narrow](${narrow})`,
    `| Plan | Picture |\n| --- | --- |\n| A | ![In a table](${photo}) |`, "Last words",
  ].join("\n\n") + "\n";
  const created = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title: `Image sizes ${Date.now()}`, markdown } });
  expect(created.ok()).toBe(true);
  const { documentId, sourceId } = await created.json();
  const { link } = await (await page.request.post(`/api/documents/${documentId}/share-links`, { data: {} })).json();
  note = { workspaceId, documentId, sourceId, share: link.path, photo, narrow };
  await page.close();
});

async function open(browser: Browser, options: { width: number; height: number; scale: number }, baseURL: string, path: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: options.width, height: options.height }, deviceScaleFactor: options.scale });
  const page = await context.newPage();
  const requested: string[] = [];
  page.on("request", request => {
    const { pathname, search } = new URL(request.url());
    if (pathname.includes("/assets/")) requested.push(pathname + search);
  });
  await page.goto(path);
  return { page, context, requested };
}

for (const { name, width, height, scale, photo, quarter } of [
  { name: "a desktop screen", width: 1280, height: 800, scale: 1, photo: 1080, quarter: 320 },
  { name: "a sharp desktop screen", width: 1440, height: 900, scale: 2, photo: 1680, quarter: 320 },
  { name: "a phone", width: 390, height: 844, scale: 3, photo: 1080, quarter: 320 },
]) {
  test(`a shared page on ${name} loads the size each image is drawn at, and the original only when it is enlarged`, async ({ browser, baseURL }) => {
    const { page, context, requested } = await open(browser, { width, height, scale }, baseURL!, note.share);
    try {
      const path = note.share + note.photo.slice(4);
      for (const shown of ["Photo", "Quarter", "Narrow", "In a table"]) await reached(image(page, shown));
      expect(await address(page, "Photo")).toBe(`${path}?w=${photo}`);
      expect(await address(page, "Quarter")).toBe(`${path}?w=${quarter}`);
      await expect(image(page, "Photo")).toHaveAttribute("src", path);
      // `sizes` must not stretch an image the column is wider than, and its border must not shrink it.
      const column = (await image(page, "Narrow").locator("xpath=ancestor::p").boundingBox())!.width;
      expect((await image(page, "Narrow").boundingBox())!.width).toBeCloseTo(Math.min(600 + 2, column), 0);
      expect(requested).not.toContain(path);

      await image(page, "Photo").click();
      const viewer = page.getByRole("dialog").getByRole("img");
      await expect(viewer).toBeVisible(ROUND_TRIP);
      await expect(viewer).toHaveJSProperty("naturalWidth", 2200);
      expect(new URL(await viewer.evaluate(element => (element as HTMLImageElement).currentSrc)).search).toBe("");
      expect(requested.filter(url => url === path)).toHaveLength(1);
    } finally { await context.close(); }
  });
}

test("an image keeps its place while it loads, and the browser's own menu acts on the original", async ({ browser, baseURL }) => {
  const { page, context } = await open(browser, { width: 1280, height: 800, scale: 1 }, baseURL!, "about:blank");
  try {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(url => url.pathname.includes("/assets/"), async route => { await held; await route.continue(); });
    await page.goto(note.share, { waitUntil: "domcontentloaded" });
    const photo = image(page, "Photo");
    await expect(photo).toBeVisible(ROUND_TRIP);
    const before = (await photo.boundingBox())!;
    expect(before.width / before.height).toBeCloseTo(2, 1);
    release();
    await reached(photo);
    expect(await photo.boundingBox()).toEqual(before);

    await photo.click({ button: "right" });
    await expect.poll(() => address(page, "Photo"), ROUND_TRIP).toBe(note.share + note.photo.slice(4));
    expect(await photo.boundingBox()).toEqual(before);
  } finally { await context.close(); }
});

test("a locked page in the Hub is sized, and editing it loads the originals", async ({ page }) => {
  const path = mySpacePaths(note.workspaceId).document(note);
  expect((await page.request.put(`/api/documents/${note.documentId}/lock`, { data: { locked: true } })).ok()).toBe(true);
  try {
    await page.goto(path);
    await reached(image(page, "Photo"));
    expect(await address(page, "Photo")).toBe(`${note.photo}?w=1080`);
    expect(await address(page, "Quarter")).toBe(`${note.photo}?w=320`);
  } finally {
    expect((await page.request.put(`/api/documents/${note.documentId}/lock`, { data: { locked: false } })).ok()).toBe(true);
  }
  await page.goto(path);
  await expect(page.locator('main .ProseMirror[aria-label="Content"]')).toBeEditable(ROUND_TRIP);
  await reached(image(page, "Photo"));
  expect(await address(page, "Photo")).toBe(note.photo);
});

test("the copied address of a size is pasted as the image, and Undo takes the paste back", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`${mySpacePaths(note.workspaceId).newDocument}?compose&title=Pasted%20address`);
  const editor = page.locator('main .ProseMirror[aria-label="Content"]');
  await expect(editor).toBeEditable(ROUND_TRIP);
  await page.evaluate(path => navigator.clipboard.writeText(`${location.origin}${path}?w=1080`), note.photo);
  await editor.click();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(editor.getByRole("link")).toHaveAttribute("href", new URL(note.photo, page.url()).href);

  await page.getByRole("button", { name: /^Markdown( source)?$/ }).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await expect(field).not.toHaveValue(/w=1080/);
  await field.fill("Kept ");
  await field.press("End");
  await page.evaluate(path => navigator.clipboard.writeText(`![Photo](${path}?w=320)`), note.photo);
  await field.press("ControlOrMeta+v");
  await expect(field).toHaveValue(`Kept ![Photo](${note.photo})`);
  await field.press("ControlOrMeta+z");
  await expect(field).toHaveValue("Kept ");
});
