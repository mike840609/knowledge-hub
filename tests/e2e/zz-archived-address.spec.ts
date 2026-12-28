import { urlCode } from "../fixtures/url";
import { expect, test, type APIRequestContext } from "./fixtures/test";
import { compactOrigin } from "./fixtures/compact-urls";
import { phase3Origin } from "./fixtures/phase3-identities";

// Fixes from the interface review, §7 (2026-12-27): a document archived since its address was written down answered
// "does not exist" to its own owner.
const ROUND_TRIP = { timeout: 15_000 };
test.use({ baseURL: compactOrigin() });

async function archivedNote(request: APIRequestContext) {
  const { items } = await (await request.get("/api/workspaces")).json() as { items: { id: string; type: string }[] };
  const workspaceId = items.find((item) => item.type === "PERSONAL")!.id;
  const title = `Put away ${crypto.randomUUID()}`;
  const created = await request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: "Words worth keeping." } });
  expect(created.ok()).toBe(true);
  const { documentId, sourceId } = await created.json() as { documentId: string; sourceId: string };
  expect((await request.post(`/api/documents/${documentId}/archive`)).ok()).toBe(true);
  return { title, documentId, sourceId, path: `/d/${urlCode(documentId)}`, scoped: `/w/${workspaceId}/knowledge/${sourceId}/${documentId}` };
}

test("an archived document opens at its own address, says so above its title, and is put back from there", async ({ page, request }) => {
  const doc = await archivedNote(request);
  // Answered before anything is streamed, with the rest of the address kept.
  const answer = await request.get(`${doc.path}?graph=2`, { maxRedirects: 0 });
  expect(answer.status()).toBe(307);
  expect(answer.headers().location).toBe(`${doc.path}?graph=2&includeArchived=true`);

  await page.goto(doc.path);
  await expect(page).toHaveURL(`${doc.path}?includeArchived=true`);
  const main = page.locator("main");
  const line = main.locator("[data-archived-line]");
  const heading = main.getByRole("heading", { name: doc.title, level: 1 });
  await expect(line).toContainText("This document is archived.");
  await expect(heading).toBeVisible();
  const [over, under] = [(await line.boundingBox())!, (await heading.boundingBox())!];
  expect(over.y + over.height).toBeLessThanOrEqual(under.y);
  await expect(main.getByText("Words worth keeping.", { exact: true })).toBeVisible();
  await expect(main.locator('[contenteditable="true"]')).toHaveCount(0);

  await line.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `Restored “${doc.title}”.` })).toBeVisible(ROUND_TRIP);
  await expect(line).toHaveCount(0, ROUND_TRIP);
  await expect(main.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(doc.title, ROUND_TRIP);
  expect((await request.get(doc.path, { maxRedirects: 0 })).status()).toBe(200);
});

test("its old address, with the workspace in it, leads to the same page", async ({ page, request }) => {
  const doc = await archivedNote(request);
  await page.goto(doc.scoped);
  await expect(page).toHaveURL(`${doc.path}?includeArchived=true`);
  await expect(page.locator("main [data-archived-line]")).toBeVisible();
  // And where that is the address in use.
  await page.goto(`http://127.0.0.1:${process.env.KM_E2E_PORT ?? "3101"}${doc.scoped}`);
  await expect(page).toHaveURL(`http://127.0.0.1:${process.env.KM_E2E_PORT ?? "3101"}${doc.scoped}?includeArchived=true`, ROUND_TRIP);
  await expect(page.locator("main [data-archived-line]")).toBeVisible(ROUND_TRIP);
});

test("nobody else learns that it exists", async ({ page, request }) => {
  const doc = await archivedNote(request);
  const elsewhere = phase3Origin("viewer");
  expect((await request.get(elsewhere + doc.path, { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.get(`${elsewhere}${doc.path}?includeArchived=true`, { maxRedirects: 0 })).status()).toBe(404);
  await page.goto(elsewhere + doc.scoped);
  await expect(page.getByText(doc.title)).toHaveCount(0);
  await expect(page.locator("[data-archived-line]")).toHaveCount(0);
});

test("hiding archived documents leaves the archived one that is open", async ({ page, request }) => {
  const doc = await archivedNote(request);
  await page.goto(doc.path);
  await expect(page.locator("main [data-archived-line]")).toBeVisible();
  await page.getByRole("button", { name: "Document options" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show archived" }).click();
  await expect(page).not.toHaveURL(/includeArchived/, ROUND_TRIP);
  await expect(page).not.toHaveURL(new RegExp(doc.path), ROUND_TRIP);
  await expect(page.getByRole("treeitem", { name: doc.title })).toHaveCount(0);
  await page.getByRole("button", { name: "Document options" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Show archived" })).toHaveAttribute("aria-checked", "false");
});
