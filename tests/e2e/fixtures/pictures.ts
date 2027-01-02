import sharp from "sharp";
import { expect, type Locator, type Page } from "./test";
import { mySpacePaths, personalWorkspaceId } from "./my-space";

const COLOURS = ["#2b6cb0", "#b7791f", "#2f855a", "#805ad5", "#c53030"];

/** A note of the caller's own. Its Markdown is written from the addresses of uploaded pictures of these sizes. */
export async function pictureNote(page: Page, origin: string, sizes: [number, number][], markdown: (...urls: string[]) => string) {
  const workspaceId = await personalWorkspaceId(page);
  const urls: string[] = [];
  for (const [i, [width, height]] of sizes.entries()) {
    const data = await sharp({ create: { width, height, channels: 3, background: COLOURS[i % COLOURS.length] } }).png().toBuffer();
    const upload = await page.request.post(`/api/workspaces/${workspaceId}/images`, { data, headers: { origin, "Content-Type": "image/png" } });
    expect(upload.ok()).toBeTruthy();
    urls.push((await upload.json()).url);
  }
  const title = "Pictures " + Date.now();
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: markdown(...urls) } });
  expect(response.ok()).toBeTruthy();
  const note = await response.json() as { documentId: string; sourceId: string };
  const paths = mySpacePaths(workspaceId);
  return { ...note, workspaceId, urls, title, base: paths.base, path: paths.document(note) };
}

/** The note in the rendered editor, with its pictures on screen. */
export async function openEditor(page: Page, path: string) {
  await page.goto(path);
  const editor = page.locator('main .ProseMirror[aria-label="Content"]');
  await expect(editor).toBeEditable({ timeout: 15_000 });
  return editor;
}

/** A link to the note that anyone may open, and how to take it back. */
export async function shareNote(page: Page, documentId: string) {
  const response = await page.request.post(`/api/documents/${documentId}/share-links`, { data: {} });
  expect(response.ok()).toBeTruthy();
  const { link } = await response.json() as { link: { id: string; path: string } };
  return { path: link.path, revoke: () => page.request.post(`/api/share-links/${link.id}/revoke`) };
}

export async function loaded(images: Locator) {
  await expect.poll(() => images.evaluateAll(all => (all as HTMLImageElement[]).every(image => { image.loading = "eager"; return image.complete && image.naturalWidth > 0; }))).toBe(true);
}

type At = [x: number, y: number];
/** Real touches, several at once. A finger is known by its place in the list. */
export async function fingers(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", points: At[] = [], first = 0) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i + first })) });
  return {
    down: (...points: At[]) => send("touchStart", points),
    move: (...points: At[]) => send("touchMove", points),
    /** Every finger leaves, or only the second one. */
    up: () => send("touchEnd"),
    upSecond: (point: At) => send("touchEnd", [point], 1),
    cancel: () => send("touchCancel"),
    async drag(from: At, to: At, steps = 6) {
      await send("touchStart", [from]);
      for (let i = 1; i <= steps; i++) await send("touchMove", [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]]);
      await send("touchEnd");
    },
  };
}
