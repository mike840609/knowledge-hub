import { compactSharePath, urlCode } from "../fixtures/url";
import { expect, test } from "./fixtures/test";
import { phase3Origin } from "./fixtures/phase3-identities";
import { createReviewDocument } from "./fixtures/document-review";
import type { APIRequestContext } from "@playwright/test";

/**
 * "Open in Knowledge Hub" by somebody who may not open the document itself
 * (`docs/superpowers/specs/2026-12-27-ui-review-fixes-design.md` §5): the same share, document and discussion,
 * in the Hub's own reader. It grants nothing the link does not.
 */
const ROUND_TRIP = { timeout: 15_000 };
const owner = phase3Origin("reviewOwner"), reader = phase3Origin("nonCreator");
const PASSAGE = { schemaVersion: 1, blockPath: [0], blockKind: "paragraph", startUtf16: 2, endUtf16: 9, exact: "😀 bold", prefix: "A ", suffix: " passage to review." };

async function personalWorkspace(request: APIRequestContext, origin: string): Promise<string> {
  const response = await request.get(`${origin}/api/workspaces`);
  expect(response.ok()).toBe(true);
  return (await response.json()).items.find((item: { type: string }) => item.type === "PERSONAL").id;
}

async function anyoneWithTheLink(request: APIRequestContext, target: string): Promise<string> {
  const created = await request.post(`${owner}${target}/share-links`, { data: { label: "readers", expiresInDays: 1 } });
  expect(created.status()).toBe(201);
  return compactSharePath((await created.json()).link.path as string);
}

test("a reader without access keeps the document and the discussion they were on, and can save the share", async ({ page, request }) => {
  const readerWorkspace = await personalWorkspace(request, reader);
  const doc = await createReviewDocument(request);
  const thread = await request.post(`${owner}/api/documents/${doc.documentId}/review-threads`, { headers: { Origin: owner }, data: { expectedRevisionId: doc.revisionId, anchor: PASSAGE, body: "Is this still so?", idempotencyKey: crypto.randomUUID() } });
  expect(thread.status()).toBe(201);
  const threadId = ((await thread.json()) as { id: string }).id;
  const path = await anyoneWithTheLink(request, `/api/documents/${doc.documentId}`);

  await page.goto(`${reader}${path}?thread=${threadId}`);
  const title = await page.getByRole("heading", { level: 1 }).innerText();
  await page.getByRole("link", { name: "Open in Knowledge Hub", exact: true }).click();
  await expect(page).toHaveURL(`${reader}/w/${readerWorkspace}/shares/${path.slice("/s/".length)}?thread=${threadId}`, ROUND_TRIP);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.getByRole("complementary", { name: "Workspace navigation", exact: true })).toBeVisible();
  await expect(page.locator(`[data-review-thread="${threadId}"]`).filter({ visible: true })).toContainText("Is this still so?", ROUND_TRIP);

  // Kept with the reader's own shares, as on the public page.
  await page.getByRole("button", { name: "Save share", exact: true }).click();
  await expect(page.getByText("Saved to Shares.")).toBeVisible(ROUND_TRIP);
  await page.getByRole("link", { name: "View saved shares", exact: true }).click();
  await expect(page.getByRole("main").getByText(title, { exact: true })).toBeVisible(ROUND_TRIP);

  // The document's own address is as closed to them as it was.
  expect((await request.get(`${reader}/w/${doc.workspaceId}/knowledge/${doc.sourceId}/${doc.documentId}`)).status()).toBe(404);
});

test("a shared folder opens on the document that was being read, and an empty one says that it is empty", async ({ page, request }) => {
  const readerWorkspace = await personalWorkspace(request, reader);
  const ownerWorkspace = await personalWorkspace(request, owner);
  const stamp = Date.now();
  const folderCalled = async (name: string) => {
    const response = await request.post(`${owner}/api/workspaces/${ownerWorkspace}/folders`, { data: { name, parentId: null } });
    expect(response.status()).toBe(201);
    return ((await response.json()) as { treeNodeId: string }).treeNodeId;
  };
  const folderId = await folderCalled(`Open F ${stamp}`);
  const documents: string[] = [];
  for (const title of [`Open first ${stamp}`, `Open second ${stamp}`]) {
    const response = await request.post(`${owner}/api/workspaces/${ownerWorkspace}/documents`, { data: { title, markdown: "Body.", parentId: folderId } });
    expect(response.status()).toBe(201);
    documents.push(((await response.json()) as { documentId: string }).documentId);
  }
  const path = await anyoneWithTheLink(request, `/api/tree-nodes/${folderId}`);
  for (const [index, documentId] of documents.entries()) {
    await page.goto(`${reader}${path}?d=${documentId}`);
    await page.getByRole("link", { name: "Open in Knowledge Hub", exact: true }).click();
    await expect(page).toHaveURL(`${reader}/w/${readerWorkspace}/shares/${path.slice("/s/".length)}?d=${urlCode(documentId)}`, ROUND_TRIP);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Open ${["first", "second"][index]} ${stamp}`);
  }
  const empty = await anyoneWithTheLink(request, `/api/tree-nodes/${await folderCalled(`Open empty ${stamp}`)}`);
  await page.goto(`${reader}${empty}`);
  await page.getByRole("link", { name: "Open in Knowledge Hub", exact: true }).click();
  await expect(page).toHaveURL(`${reader}/w/${readerWorkspace}/shares/${empty.slice("/s/".length)}`, ROUND_TRIP);
  await expect(page.getByText("This folder has no documents yet.")).toBeVisible();
});

/** A folder of its own with one document in it, several screens long. */
async function folderWithLongDocument(request: APIRequestContext, name: string) {
  const ownerWorkspace = await personalWorkspace(request, owner);
  const folder = await request.post(`${owner}/api/workspaces/${ownerWorkspace}/folders`, { data: { name, parentId: null } });
  expect(folder.status()).toBe(201);
  const folderId = ((await folder.json()) as { treeNodeId: string }).treeNodeId;
  const markdown = ["## Install", ...Array(40).fill("Step text."), "## Configure", ...Array(40).fill("More text.")].join("\n\n");
  const made = await request.post(`${owner}/api/workspaces/${ownerWorkspace}/documents`, { data: { title: `Read ${name}`, markdown, parentId: folderId } });
  expect(made.status()).toBe(201);
  return { folderId, documentId: ((await made.json()) as { documentId: string }).documentId };
}

test("a folder's list stays with its reader while the text scrolls in the Hub's pane", async ({ page, request }) => {
  const readerWorkspace = await personalWorkspace(request, reader);
  const name = `Stays F ${Date.now()}`;
  const { folderId } = await folderWithLongDocument(request, name);
  await page.goto(`${reader}/w/${readerWorkspace}/shares/${(await anyoneWithTheLink(request, `/api/tree-nodes/${folderId}`)).slice("/s/".length)}`);
  const pane = page.locator("#kh-workspace-main");
  const list = page.getByRole("navigation", { name, exact: true });
  const read = (part: "start" | "end") => pane.evaluate((element, at) => { element.scrollTop = at === "end" ? element.scrollHeight : 0; }, part);

  // Under the pane's bar and as high as the rest of it, beside the Hub's sidebar or, in a narrow window, below its top bar.
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 900 });
    for (const part of ["start", "end"] as const) {
      await read(part);
      const around = (await pane.boundingBox())!;
      expect(await list.boundingBox(), `${width}px, ${part}`).toMatchObject({ x: around.x, y: around.y + 56, height: around.height - 56 });
    }
  }

  // On a phone its button shows it over the text, wherever in the text that is.
  await page.setViewportSize({ width: 390, height: 844 });
  await read("end");
  await page.getByRole("button", { name: "Folder contents", exact: true }).click();
  await expect(list.getByRole("link", { name: `Read ${name}`, exact: true })).toBeInViewport();
  expect((await list.boundingBox())!.y).toBe((await pane.boundingBox())!.y + 56);
});

test("the outline has its place beside the Hub's sidebar and a folder's tree, and follows the reader", async ({ page, request }) => {
  const readerWorkspace = await personalWorkspace(request, reader);
  const name = `Outline F ${Date.now()}`;
  const { folderId, documentId } = await folderWithLongDocument(request, name);
  const rail = page.getByRole("complementary", { name: "On this page" });
  const above = page.locator(".kh-share-outline summary", { hasText: "On this page" });

  for (const { target, beside, places } of [
    // The page is as wide as the window less the sidebar's 272px, and beside a folder's tree less 256px more.
    { target: `/api/documents/${documentId}`, beside: page.getByRole("complementary", { name: "Workspace navigation", exact: true }), places: { 1440: above, 1600: rail, 1920: rail } },
    { target: `/api/tree-nodes/${folderId}`, beside: page.getByRole("navigation", { name, exact: true }), places: { 1440: above, 1600: above, 1920: rail } },
  ]) {
    await page.goto(`${reader}/w/${readerWorkspace}/shares/${(await anyoneWithTheLink(request, target)).slice("/s/".length)}`);
    for (const [width, place] of Object.entries(places)) {
      await page.setViewportSize({ width: Number(width), height: 900 });
      await expect(place).toBeVisible();
      await expect(place === rail ? above : rail).toBeHidden();
      const [left, outline] = [(await beside.boundingBox())!, (await place.boundingBox())!];
      expect(outline.x).toBeGreaterThanOrEqual(left.x + left.width);
    }
    await expect(rail.locator("[aria-current]")).toHaveText("Install");
    // Here a pane scrolls and not the window. At its end the last entry is the current one.
    await page.locator("#kh-workspace-main").evaluate((pane) => { pane.scrollTop = pane.scrollHeight; });
    await expect(rail.locator("[aria-current]")).toHaveText("Configure");
  }
});
