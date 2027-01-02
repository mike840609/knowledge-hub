import { expect, test, type Locator, type Page } from "./fixtures/test";
import { actions } from "./fixtures/image-actions";
import { loaded, openEditor, pictureNote, shareNote } from "./fixtures/pictures";

const ROW = "<!-- kh-image-row -->";
const SIZES: [number, number][] = [[600, 400], [400, 500], [500, 500]];

/** Where each picture of a row stands, from the first one's corner. */
const shape = (row: Locator) => row.evaluate(element => {
  // The editor has an image without an address of its own in every paragraph that ends with one.
  const boxes = [...element.querySelectorAll("img[src]")].map(image => image.getBoundingClientRect());
  return {
    width: Math.round(element.getBoundingClientRect().width),
    pictures: boxes.map(box => [box.left - boxes[0].left, box.top - boxes[0].top, box.width, box.height].map(Math.round)),
  };
});
const across = ({ pictures }: Awaited<ReturnType<typeof shape>>) => new Set(pictures.map(([left]) => left)).size;

const choose = async (page: Page, name: string) => {
  await page.keyboard.press("Tab");
  await expect(actions(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name, exact: true }).press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
};
/** Puts the caret at one end of a text. Keys follow a click here faster than the browser tells the editor about its caret. */
const caretTo = async (page: Page, text: Locator, key: "Home" | "End") => {
  await text.click();
  await page.waitForTimeout(150);
  await page.keyboard.press(key);
  await page.waitForTimeout(150);
};
const alts = (images: Locator) => images.evaluateAll(all => all.map(image => (image as HTMLImageElement).alt).join(""));

test("a row stands the same in the editor, in a past version and on a shared page, at every width", async ({ page, baseURL }) => {
  const note = await pictureNote(page, baseURL!, SIZES, (a, b, c) => [
    "Before", `![A](${a})![B](${b})${ROW}`, `![C](${a})\n![D](${b})<!-- kh-image width=25% align=right -->\n![E](${c})${ROW}`, "After",
  ].join("\n\n") + "\n");
  const widths = [1280, 760, 390];
  const measure = async (rows: Locator) => {
    const seen = [];
    await expect(rows).toHaveCount(2);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await loaded(rows.locator("img[src]"));
      for (const row of await rows.all()) seen.push(await shape(row));
    }
    return seen;
  };
  const editor = await openEditor(page, note.path);
  const edited = await measure(editor.locator("[data-kh-image-row]"));
  for (const [i, { width, pictures }] of edited.entries()) {
    const columns = width >= 576 ? pictures.length : width >= 416 ? 2 : 1;
    expect(across(edited[i]), `${pictures.length} pictures in ${width}px`).toBe(columns);
    // Equal columns, nothing cropped, and a picture's own width waits.
    const ratios = [[400 / 600, 500 / 400], [400 / 600, 500 / 400, 1]][i % 2];
    for (const [n, [, , w, h]] of pictures.entries()) {
      expect(Math.abs(w - (width - 12 * (columns - 1)) / columns)).toBeLessThanOrEqual(1);
      expect(Math.abs(h - w * ratios[n])).toBeLessThanOrEqual(3);
    }
  }
  expect(new Set(edited.map(({ width }) => width)).size).toBeGreaterThanOrEqual(2);

  await page.goto(note.path + "?revision=1");
  await expect(page.getByText("Viewing revision 1")).toBeVisible();
  const reader = page.locator("article [data-kh-image-row]");
  const past = await measure(reader);
  const link = await shareNote(page, note.documentId);
  let shared: typeof past;
  try {
    await page.goto(link.path);
    shared = await measure(reader);
    await reader.first().locator("img").first().hover();
    await expect(actions(page)).toHaveCount(0);
  } finally {
    await link.revoke();
  }
  // Each page gives its column its own width. Where two are as wide, the rows are the same to the pixel.
  const known = new Map<string, unknown>();
  for (const row of [...edited, ...past, ...shared]) {
    const key = `${row.pictures.length} in ${row.width}`;
    if (known.has(key)) expect(row.pictures, key).toEqual(known.get(key));
    known.set(key, row.pictures);
    expect(across(row), key).toBe(row.width >= 576 ? row.pictures.length : row.width >= 416 ? 2 : 1);
  }
});

test("a row is made, changed and taken apart with the keyboard, each step undone by one Undo, and saved", async ({ page, baseURL }) => {
  const note = await pictureNote(page, baseURL!, SIZES, (a, b, c) => `Before\n\n![A](${a})\n\n![B](${b})\n\n![C](${c})\n\nAfter\n`);
  const saves: string[] = [];
  page.on("request", request => { if (request.method() === "PATCH" && request.url().endsWith(`/api/documents/${note.documentId}`)) saves.push(request.postDataJSON().markdown); });
  const editor = await openEditor(page, note.path);
  const images = editor.locator('img[src^="/api/assets/"]');
  await expect(images).toHaveCount(3);
  const row = editor.locator("p[data-kh-image-row]");
  await images.nth(1).click();
  await choose(page, "Put beside previous image");
  await expect(row).toHaveAttribute("data-kh-image-row", "2");
  await expect(editor).toBeFocused();
  await images.nth(2).click();
  await choose(page, "Put beside previous image");
  await expect(row).toHaveAttribute("data-kh-image-row", "3");
  await choose(page, "Move left");
  expect(await alts(images)).toBe("ACB");
  const [a, b, c] = note.urls;
  await expect.poll(() => saves.at(-1)).toBe(`Before\n\n![A](${a})![C](${c})![B](${b})${ROW}\n\nAfter\n`);
  await choose(page, "Take out of row");
  await expect(row).toHaveAttribute("data-kh-image-row", "2");
  expect(await alts(images)).toBe("ABC");
  for (const [pictures, size] of [["ACB", "3"], ["ABC", "3"], ["ABC", "2"]] as const) {
    await page.keyboard.press("ControlOrMeta+z");
    await expect(row).toHaveAttribute("data-kh-image-row", size);
    expect(await alts(images)).toBe(pictures);
  }
  await page.keyboard.press("ControlOrMeta+z");
  await expect(row).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(row).toHaveAttribute("data-kh-image-row", "3");
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", { timeout: 15_000 });
  await page.reload();
  await expect(row).toHaveAttribute("data-kh-image-row", "3", { timeout: 15_000 });
  expect(await alts(images)).toBe("ACB");

  // Typing elsewhere writes the row as it was.
  await caretTo(page, editor.getByText("After"), "End");
  await page.keyboard.insertText(" all");
  await expect.poll(() => saves.at(-1)).toBe(`Before\n\n![A](${a})![C](${c})![B](${b})${ROW}\n\nAfter all\n`);
});

test("keys and an input method around a row leave it whole", async ({ page, baseURL, browserName }) => {
  const note = await pictureNote(page, baseURL!, SIZES.slice(0, 2), (a, b) => `Before\n\n![A](${a})![B](${b})${ROW}\n\nAfter\n`);
  const editor = await openEditor(page, note.path);
  const row = editor.locator("p[data-kh-image-row]");
  const texts = () => editor.locator("p").evaluateAll(all => all.map(p => p.querySelector("img") ? "row" : p.textContent));
  await caretTo(page, editor.getByText("After"), "Home");
  // The pictures are stops on the way, and nothing is joined into the row.
  await page.keyboard.press("ArrowLeft");
  await expect(editor.locator("img.ProseMirror-selectednode")).toHaveAttribute("alt", "B");
  await page.keyboard.press("Enter");
  await expect.poll(texts).toEqual(["Before", "row", "", "After"]);
  await page.keyboard.insertText("Under");
  await expect.poll(texts).toEqual(["Before", "row", "Under", "After"]);
  await expect(row).toHaveAttribute("data-kh-image-row", "2");
  if (browserName !== "chromium") return;
  await editor.locator('img[alt="A"]').click();
  await expect(editor.locator("img.ProseMirror-selectednode")).toHaveAttribute("alt", "A");
  const session = await page.context().newCDPSession(page);
  for (const text of ["中", "中文"]) await session.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await session.send("Input.insertText", { text: "中文" });
  await expect.poll(async () => (await texts()).join("|")).toMatch(/^Before\|(中文\|row|row\|中文)\|Under\|After$/);
  await expect(row).toHaveAttribute("data-kh-image-row", "2");
});
