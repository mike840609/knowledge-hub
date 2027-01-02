import { expect, test, type Page } from "./fixtures/test";
import { fingers, pictureNote, shareNote } from "./fixtures/pictures";

const SIZES: [number, number][] = [[1200, 800], [600, 900], [900, 900], [400, 300]];
/** So far that the page itself does not load the next picture yet: the browser starts up to 8,000px ahead. */
const LONG = Array.from({ length: 300 }, (_, i) => `Line ${i + 1} of the text between two pictures.`).join("\n\n");

const viewer = (page: Page) => page.getByRole("region", { name: "Image preview" });
const count = (page: Page) => page.getByRole("dialog").locator("p[aria-live]");
/** Shows this, and has the keyboard: the focus comes a moment after the picture. */
async function expectOpen(page: Page, shows: string) {
  await expect(count(page)).toHaveText(shows);
  await expect(page.getByRole("dialog").filter({ has: viewer(page) })).toBeFocused();
}
const enlarge = (page: Page, name: string) => page.getByRole("button", { name: `Enlarge image: ${name}`, exact: true });

/** How large the picture on screen is, and where its middle is from the middle of the stage. */
const shown = (page: Page) => viewer(page).evaluate(stage => {
  const box = stage.getBoundingClientRect();
  const image = stage.querySelector(":scope > :not([aria-hidden]) img") as HTMLImageElement | null;
  if (!image?.complete || !image.naturalWidth) return null;
  const at = image.getBoundingClientRect();
  return {
    alt: image.alt, zoom: Math.round(at.width / image.offsetWidth * 100),
    x: Math.round(at.left + at.width / 2 - box.left - box.width / 2), y: Math.round(at.top + at.height / 2 - box.top - box.height / 2),
  };
});
/** The middle of the stage, once the dialog has grown to its full size. */
const middle = async (page: Page): Promise<[number, number]> => {
  await page.getByRole("dialog").evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)).then(() => {}));
  const box = (await viewer(page).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};

test("a shared article's pictures are stepped through with keys and buttons, and the last one gets the focus back", async ({ page, baseURL }) => {
  const note = await pictureNote(page, baseURL!, SIZES, (a, b, c, d) => [
    `![A](${a})`, `[![Linked](${b})](https://example.com)`, "![Blocked](https://example.com/elsewhere.png)", LONG, `![B](${b})![C](${c})<!-- kh-image-row -->`, LONG, `![D](${d})`,
  ].join("\n\n") + "\n");
  const link = await shareNote(page, note.documentId);
  const asked = new Set<string>();
  page.on("request", request => { const i = note.urls.findIndex(url => request.url().endsWith(url.split("/").at(-1)!)); if (i >= 0) asked.add("ABCD"[i]); });
  try {
    await page.goto(link.path);
    await enlarge(page, "A").click();
    await expectOpen(page, "1 of 4: A");
    await expect.poll(() => shown(page)).toMatchObject({ alt: "A", zoom: 100 });
    await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();
    // The neighbour is ready. (B is also the linked picture above, which the page itself shows.)
    await expect(viewer(page).locator("img")).toHaveCount(2);
    expect([...asked].sort()).toEqual(["A", "B"]);
    // It shows what this page may load: the share's own address.
    await expect(viewer(page).getByRole("img", { name: "A", exact: true })).toHaveAttribute("src", new RegExp(`^${link.path}/assets/`));

    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("2 of 4: B");
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 100, x: 0, y: 0 });
    await expect.poll(() => [...asked].sort()).toEqual(["A", "B", "C"]);
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 150 });
    await page.getByRole("button", { name: "Next" }).click();
    await expect(count(page)).toHaveText("3 of 4: C");
    await expect.poll(() => shown(page)).toMatchObject({ alt: "C", zoom: 100 });
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("4 of 4: D");
    // The ends do not wrap, and the button that has the focus keeps it.
    await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Next" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(count(page)).toHaveText("4 of 4: D");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(enlarge(page, "D")).toBeFocused();
    await expect(enlarge(page, "D")).toBeInViewport({ ratio: 0.9 });
    await page.keyboard.press("Enter");
    await expect(count(page)).toHaveText("4 of 4: D");
  } finally {
    await link.revoke();
  }
});

test("the mouse looks closer, moves the picture and goes back, and the page behind stays as it is", async ({ page, baseURL }) => {
  const note = await pictureNote(page, baseURL!, [[2400, 1600]], a => `![Large](${a})\n\n${LONG}\n`);
  await page.goto(note.path + "?revision=1");
  await enlarge(page, "Large").click();
  // One picture: nothing to step to.
  await expect(page.getByRole("button", { name: "Next" })).toHaveCount(0);
  await expect.poll(() => shown(page)).toMatchObject({ zoom: 100, x: 0, y: 0 });
  const [x, y] = await middle(page);
  await page.mouse.dblclick(x + 100, y + 50);
  // What was under the pointer still is.
  await expect.poll(() => shown(page)).toMatchObject({ zoom: 200, x: -100, y: -50 });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => shown(page)).toMatchObject({ zoom: 200, x: -40, y: -20 });
  // Its edges stay at the edges of the stage.
  await page.mouse.down();
  await page.mouse.move(x + 900, y + 700, { steps: 5 });
  await page.mouse.up();
  const edge = await viewer(page).evaluate(stage => {
    const box = stage.getBoundingClientRect(), image = stage.querySelector("img")!.getBoundingClientRect();
    return [image.left - box.left, image.top - box.top].map(Math.round);
  });
  expect(edge[0]).toBeLessThanOrEqual(1);
  expect(edge[1]).toBeLessThanOrEqual(1);
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 60);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await shown(page))!.zoom).toBeLessThan(200);
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
  await page.getByRole("button", { name: "Reset zoom" }).click();
  await expect.poll(() => shown(page)).toMatchObject({ zoom: 100, x: 0, y: 0 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await viewer(page).locator("img").evaluate(image => Number.parseFloat(getComputedStyle(image).transitionDuration))).toBeLessThan(0.001);
});

test("a peek beside a document has pictures of its own, and Escape closes only the viewer", async ({ page, baseURL }) => {
  const peeked = await pictureNote(page, baseURL!, SIZES.slice(0, 2), (a, b) => `![First](${a})\n\n![Second](${b})\n`);
  const note = await pictureNote(page, baseURL!, SIZES.slice(0, 3), (a, b, c) => `See [[${peeked.title}]].\n\n![A](${a})![B](${b})![C](${c})<!-- kh-image-row -->\n`);
  await page.goto(note.path + "?revision=1");
  await expect(enlarge(page, "C")).toBeVisible();
  const details = page.locator("main").getByRole("button", { name: "Details", exact: true });
  if (await details.getAttribute("aria-expanded") !== "true") await details.click();
  await page.getByRole("tab", { name: "Links" }).click();
  await page.locator('[data-links-section="outgoing"] a').filter({ hasText: peeked.title }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open in side peek" }).click();
  const peek = page.getByTestId("side-peek");
  await peek.getByRole("button", { name: "Enlarge image: Second", exact: true }).click();
  await expectOpen(page, "2 of 2: Second");
  await page.keyboard.press("ArrowLeft");
  await expect(count(page)).toHaveText("1 of 2: First");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  await expect(peek.getByRole("button", { name: "Enlarge image: First", exact: true })).toBeFocused();
  await enlarge(page, "B").click();
  await expect(count(page)).toHaveText("2 of 3: B");
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("two fingers zoom, one moves, two taps look closer and a swipe changes the picture", async ({ page, baseURL, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chromium takes several touches from a test.");
    const note = await pictureNote(page, baseURL!, [[1200, 1600], [1200, 900], [900, 900]], (a, b, c) => `![A](${a})\n\n![B](${b})\n\n![C](${c})\n`);
    await page.goto(note.path + "?revision=1");
    await enlarge(page, "B").tap();
    await expect(count(page)).toHaveText("2 of 3: B");
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 100 });
    const touch = await fingers(page);
    const [x, y] = await middle(page);

    // Two fingers, 40px apart and then 100px, about a point 40px right of and 30px above the middle.
    await touch.down([x + 20, y - 30], [x + 60, y - 30]);
    for (const by of [6, 12, 18, 24, 30]) await touch.move([x + 20 - by, y - 30], [x + 60 + by, y - 30]);
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 250, x: -60 });
    // One finger leaves. The other moves the picture, and never changes it.
    await touch.upSecond([x + 90, y - 30]);
    for (const by of [20, 40, 60, 80, 100, 120, 140]) await touch.move([x - 10 - by, y - 30]);
    await touch.up();
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 250, x: -200 });
    // The page itself has neither zoomed nor moved.
    expect(await page.evaluate(() => [window.visualViewport!.scale, window.visualViewport!.offsetLeft])).toEqual([1, 0]);

    await page.waitForTimeout(350);
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 100, x: 0, y: 0 });
    await page.waitForTimeout(350);
    await page.touchscreen.tap(x + 50, y + 20);
    await page.touchscreen.tap(x + 50, y + 20);
    // Until it fills the stage. At 200% a landscape picture would still be a strip across a phone.
    await expect.poll(async () => {
      const { alt, zoom, x } = (await shown(page))!;
      return alt === "B" && zoom > 200 && zoom < 300 && Math.abs(x + 50 * (zoom / 100 - 1)) <= 1;
    }).toBe(true);
    await page.waitForTimeout(350);
    await page.getByRole("button", { name: "Reset zoom" }).tap();

    // Too short, mostly vertical, or taken away by the system: the same picture, back in its place.
    await touch.drag([x, y], [x - 60, y]);
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 100, x: 0 });
    await touch.drag([x, y - 100], [x - 120, y + 130]);
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 100, x: 0 });
    await touch.down([x, y]);
    for (const by of [20, 80, 150]) await touch.move([x - by, y]);
    await expect.poll(async () => (await shown(page))!.x).toBe(-150);
    await touch.cancel();
    await expect.poll(() => shown(page)).toMatchObject({ alt: "B", zoom: 100, x: 0 });
    await expect(count(page)).toHaveText("2 of 3: B");

    await touch.drag([x + 60, y], [x - 60, y]);
    await expect(count(page)).toHaveText("3 of 3: C");
    await expect.poll(() => shown(page)).toMatchObject({ alt: "C", zoom: 100, x: 0 });
    await touch.drag([x + 60, y], [x - 100, y]);
    await expect(count(page)).toHaveText("3 of 3: C");
    for (const name of ["2 of 3: B", "1 of 3: A"]) {
      await touch.drag([x - 60, y], [x + 60, y]);
      await expect(count(page)).toHaveText(name);
      await expect.poll(async () => (await shown(page))?.x).toBe(0);
    }
    // The buttons are there as well, and large enough.
    await page.getByRole("button", { name: "Next" }).tap();
    await expect(count(page)).toHaveText("2 of 3: B");
    for (const name of ["Zoom out", "Zoom in", "Previous", "Next", "Close"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.height, name).toBeGreaterThanOrEqual(40);
      expect(box.x + box.width, name).toBeLessThanOrEqual(390);
    }
    await page.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(enlarge(page, "B")).toBeFocused();
  });

  test("a viewer over a peek drawer closes alone", async ({ page, baseURL }) => {
    const note = await pictureNote(page, baseURL!, SIZES.slice(0, 2), (a, b) => `![First](${a})\n\n![Second](${b})\n`);
    await page.goto(`${note.base}/search?q=${encodeURIComponent(note.title)}`);
    await page.locator("main").getByRole("button", { name: "Actions for " + note.title, exact: true }).tap();
    await page.getByRole("menuitem", { name: "Open in side peek" }).tap();
    const drawer = page.getByRole("dialog", { name: note.title, exact: true });
    const second = drawer.getByRole("button", { name: "Enlarge image: Second", exact: true });
    await second.tap();
    await expectOpen(page, "2 of 2: Second");
    await page.keyboard.press("Escape");
    await expect(viewer(page)).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(second).toBeFocused();
  });
});
