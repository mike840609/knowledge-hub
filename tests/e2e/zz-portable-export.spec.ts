import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { png } from "./fixtures/image-actions";

test("Home downloads the original WebP and offers a Markdown-only ZIP when a download exceeds the limit", async ({ page, baseURL }) => {
  const workspaceId = await personalWorkspaceId(page);
  const api = `/api/workspaces/${workspaceId}`;
  const response = await page.request.post(api + "/images", {
    data: await png(137), headers: { origin: baseURL!, "Content-Type": "image/png" },
  });
  expect(response.ok()).toBeTruthy();
  const { id, url } = await response.json();
  const layout = "<!-- kh-image width=50% align=center -->";
  const markdown = `![Field notes](${url} "Plate 1")${layout}`;
  const note = await page.request.post(api + "/documents", { data: { title: "Portable photos 旅遊", markdown } });
  expect(note.ok()).toBeTruthy();
  const { documentId } = await note.json();
  const home = mySpacePaths(workspaceId).home;
  await page.goto(home);
  const actions = page.getByRole("button", { name: "Home actions" });
  const portable = page.getByRole("menuitem", { name: "Export Markdown ZIP" });
  await actions.click();
  const [download] = await Promise.all([page.waitForEvent("download"), portable.click()]);
  expect(download.suggestedFilename()).toBe("my-space.zip");
  const file = (await download.path())!;
  expect(execFileSync("unzip", ["-t", file], { encoding: "utf8" })).toContain("No errors detected");
  const get = (path: string) => execFileSync("unzip", ["-p", file, path]);
  const manifest = JSON.parse(get("manifest.json").toString());
  const path = manifest.documents.find((entry: { documentId: string }) => entry.documentId === documentId).path;
  const asset = `assets/${id}.webp`;
  expect(get(path).toString()).toContain(markdown.replace(url, "../" + asset));
  expect(get(asset)).toEqual(await (await page.request.get(url)).body());

  await page.route(api + "/export", route => route.fulfill({
    status: 400, json: { error: { code: "VALIDATION_ERROR", message: "Export exceeds 64 MiB." } },
  }), { times: 1 });
  await actions.click();
  await portable.click();
  await expect(page.getByRole("status").filter({ hasText: "Export without images" })).toBeVisible();
  await expect(page).toHaveURL(home);
  await actions.click();
  const [plain] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Export without images" }).click(),
  ]);
  const original = await readFile((await plain.path())!);
  expect(original.includes(Buffer.from(markdown))).toBe(true);
  expect(original.includes(Buffer.from(asset))).toBe(false);
});
