import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { Download } from "@playwright/test";
import { expect, test, type Page } from "./fixtures/test";
import { detailedImage } from "../fixtures/detailed-image";
import { unzip } from "../fixtures/unzip";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";

// Image storage design §5: a download holds the images its documents show, at addresses that work without the Hub.
const ROUND_TRIP = { timeout: 15_000 };
const content = (page: Page) => page.locator('main .ProseMirror[aria-label="Content"]');
const idOf = (url: string) => url.split("/").at(-1)!;
type Manifest = { documents: { documentId: string; path: string; imagesNotIncluded?: string[] }[]; images: { path: string }[] };

let workspaceId: string;
let urls: string[];
test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL });
  workspaceId = await personalWorkspaceId(page);
  urls = [];
  // Each has a width of its own, by which it is told from the others.
  for (const width of [901, 902]) {
    const response = await page.request.post(`/api/workspaces/${workspaceId}/images`, {
      data: await detailedImage(width, 450, { shift: Date.now() % 90_000 }), headers: { origin: baseURL!, "Content-Type": "image/webp" },
    });
    expect(response.ok()).toBe(true);
    urls.push((await response.json()).url);
  }
  await page.close();
});

async function note(page: Page, title: string, markdown: string, parentId?: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown, ...(parentId && { parentId }) } });
  expect(response.status()).toBe(201);
  return await response.json() as { documentId: string; sourceId: string };
}

/** Unpacks a download, and opens each image a document names from the document's own folder, as an offline reader does. */
async function unpack(page: Page, download: Download, into: string) {
  const zip = (await download.path())!;
  expect(execFileSync("unzip", ["-t", zip], { encoding: "utf8" })).toContain("No errors detected");
  const files = unzip(await readFile(zip));
  for (const [path, bytes] of files) {
    const place = join(into, path.replaceAll("/", sep));
    await mkdir(dirname(place), { recursive: true });
    await writeFile(place, bytes);
  }
  const manifest = JSON.parse(files.get("manifest.json")!.toString()) as Manifest;
  return {
    files, manifest,
    open: async (documentId: string) => {
      const { path } = manifest.documents.find(document => document.documentId === documentId)!;
      const markdown = files.get(path)!.toString();
      const addresses = [...markdown.replace(/`[^`]*`/g, "").matchAll(/!\[[^\]]*\]\(([^ )]+)/g)].map(([, address]) => address);
      const viewer = posix.join(posix.dirname(path), "viewer.html");
      await writeFile(join(into, viewer), addresses.map(address => `<img src="${address}">`).join(""));
      const offline = await page.context().newPage();
      await offline.context().setOffline(true);
      await offline.goto(pathToFileURL(join(into, viewer)).href);
      await offline.evaluate(() => Promise.all([...document.images].map(image => image.decode().catch(() => undefined))));
      const widths = await offline.evaluate(() => [...document.images].map(image => image.naturalWidth));
      await offline.context().setOffline(false);
      await offline.close();
      return { path, markdown, widths };
    },
  };
}

test("a page downloads with its images, and they open from the unpacked file without the Hub", async ({ page }, info) => {
  const title = `發布流程: A/B? ${Date.now()}`;
  const document = await note(page, title, `![流程圖](${urls[0]} "Flow")<!-- kh-image width=50% -->\n\n\`![code](${urls[0]})\`\n\n![b](${urls[1]}) [open](${urls[1]})`);
  await page.goto(mySpacePaths(workspaceId).document(document));
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Download Markdown", exact: true })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download with images", exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/^發布流程.*\.zip$/);

  const { files, manifest, open } = await unpack(page, download, info.outputPath("page"));
  expect([...files.keys()].slice(1)).toEqual([...urls.map(url => `images/${idOf(url)}.webp`), "manifest.json"]);
  const { path, markdown, widths } = await open(document.documentId);
  expect(widths).toEqual([901, 902]);
  expect(path).not.toMatch(/[:?/\\]/);
  expect(markdown).toContain(`![流程圖](images/${idOf(urls[0])}.webp "Flow")<!-- kh-image width=50% -->\n\n\`![code](${urls[0]})\`\n\n![b](images/${idOf(urls[1])}.webp) [open](${urls[1]})`);
  expect(manifest.documents).toHaveLength(1);
  // The file is the picture itself, not one of its smaller copies.
  expect(files.get(`images/${idOf(urls[0])}.webp`)!.equals(await (await page.request.get(urls[0])).body())).toBe(true);
  // The page is still there, and so is the plain download.
  await expect(content(page)).toBeVisible();
  expect(await (await page.request.get(`/api/documents/${document.documentId}/export`)).text()).toContain(`![流程圖](${urls[0]} "Flow")`);
});

test("the choice appears with the first image, and waits until that is saved", async ({ page }, info) => {
  const document = await note(page, `Words first ${Date.now()}`, "Words");
  await page.goto(mySpacePaths(workspaceId).document(document));
  await expect(content(page)).toBeEditable(ROUND_TRIP);
  const actions = page.locator("main").getByRole("button", { name: "Document actions", exact: true });
  await actions.click();
  await expect(page.getByRole("menuitem", { name: "Download Markdown", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Download with images", exact: true })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Image library", exact: true }).click();
  await page.getByRole("dialog", { name: "Image library" }).getByRole("checkbox").first().check(ROUND_TRIP);
  await page.getByRole("dialog", { name: "Image library" }).getByRole("button", { name: "Insert image" }).click();
  await expect(content(page).locator("img[src^='/api/assets/']")).toHaveCount(1, ROUND_TRIP);

  // From the keyboard, in the palette.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("with images");
  await expect(page.getByRole("option", { name: /Download with images/ })).toHaveAttribute("aria-selected", "true");
  const downloading = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  const { files, open } = await unpack(page, await downloading, info.outputPath("palette"));
  expect(files.size).toBe(3);
  expect((await open(document.documentId)).widths).toEqual([expect.any(Number)]);
});

test("the My Space export holds each image once, for documents in any folder", async ({ page }, info) => {
  const stamp = Date.now();
  const folder = await page.request.post(`/api/workspaces/${workspaceId}/folders`, { data: { name: `專案 ${stamp}`, parentId: null } });
  expect(folder.status()).toBe(201);
  const { treeNodeId } = await folder.json();
  const inside = await note(page, `Inside ${stamp}`, `![a](${urls[0]})\n\n![b](${urls[1]})`, treeNodeId);
  const outside = await note(page, `Outside ${stamp}`, `![a](${urls[0]})`);
  const gone = `/api/assets/${idOf(urls[0]).slice(0, -4)}ffff`;
  const broken = await note(page, `Gone ${stamp}`, `![gone](${gone})`);
  await page.goto(mySpacePaths(workspaceId).home);
  await page.getByRole("button", { name: "Home actions" }).click();
  await expect(page.getByText("with the images uploaded to them")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export Markdown ZIP" }).click()]);
  const { files, manifest, open } = await unpack(page, download, info.outputPath("space"));
  expect((await open(inside.documentId)).widths).toEqual([901, 902]);
  expect((await open(outside.documentId)).widths).toEqual([901]);
  expect([...files.keys()].filter(path => path.includes(idOf(urls[0])))).toEqual([`images/${idOf(urls[0])}.webp`]);
  expect(manifest.images.length).toBe([...files.keys()].filter(path => path.startsWith("images/")).length);
  expect(manifest.documents.find(({ documentId }) => documentId === broken.documentId)!.imagesNotIncluded).toEqual([gone]);
  expect((await open(broken.documentId)).markdown).toContain(`![gone](${gone})`);
});
