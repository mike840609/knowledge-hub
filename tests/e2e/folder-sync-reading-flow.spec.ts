import { test, expect } from "./fixtures/test";
import { stageReadingFolder } from "./fixtures/folder-reading";
test("folder preview → durable result → revision-aware personal reading", async ({
  page,
  request,
}) => {
  const nav = await (await request.get("/api/workspaces")).json();
  const ws = nav.items.find((w: { type: string }) => w.type === "PERSONAL").id;
  const first = await stageReadingFolder(request, {
    workspaceId: ws,
    sourceName: "Reading workflow",
    fixture: "reading-flow-v1",
  });
  await page.goto(`/w/${ws}/sources/imports/${first}`);
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]+$/);
  await expect(
    page.getByRole("heading", { name: "Folder synced" }),
  ).toBeVisible();
  const workflowTree = page.getByRole("navigation", { name: "Document tree" })
    .getByRole("region", { name: "Reading workflow documents" });
  await expect(workflowTree).toBeVisible();
  const source = page.url().match(/sources\/([^/]+)\//)![1];
  await page.goto(`/w/${ws}/home`);
  await expect(page.getByRole("region", {name:"Recent", exact:true})).toBeVisible();
  await expect(page.getByRole("region", {name:"Updates"})).toHaveCount(0);
  await page.goto(`/w/${ws}/sources`);
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByText("Last synced", {exact:false}).first()).toBeVisible();
  // Source health is a section of each folder's page; the old overview lands on Sources' synced folders (2026-12-24-page-merges-design.md §3).
  await page.goto(`/w/${ws}/sources/health`);
  await expect(page).toHaveURL(new RegExp(`/w/${ws}/sources\\?sync=folders$`));
  await page.locator("a[data-list-row]").filter({hasText:"Reading workflow"}).click();
  const health = page.getByRole("region", {name:"Source health", exact:true});
  await expect(health.getByText(/No link issues or recorded import warnings\.|No issues found|Cannot resolve|Multiple articles match|warnings without/).first()).toBeVisible();
  await page.goto(`/w/${ws}/sources/${source}/health`);
  await expect(page).toHaveURL(new RegExp(`/w/${ws}/sources/${source}#source-health$`));
  await expect(health).toBeInViewport();
  await page.goto(`/w/${ws}/sources/${source}/update`);
  await page.getByText("Excluded paths", {exact:true}).click();
  await page.getByRole("textbox",{name:"One file or folder path per line, relative to the selected folder"}).fill("private");
  await expect(page.getByText("These rules are saved to the source only after Apply succeeds",{exact:false})).toBeVisible();
  await page.setViewportSize({width:1280,height:900});
  const second = await stageReadingFolder(request, {
    workspaceId: ws,
    sourceId: source,
    sourceName: "Reading workflow",
    fixture: "reading-flow-v2",
  });
  await page.goto(`/w/${ws}/sources/imports/${second}`);
  const workflowToggle = workflowTree.getByRole("button", { name: "Reading workflow", exact: true });
  if (await workflowToggle.getAttribute("aria-expanded") === "false") await workflowToggle.click();
  await expect(workflowTree.getByRole("link", { name: "Team guide", exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: /View changes:/ })
    .first()
    .click();
  await expect(
    page.getByText("New workflow: check, review, apply, and read.", {
      exact: false,
    }),
  ).toBeVisible();
  let lost = false;
  await page.route(`**/api/source-imports/${second}/apply`, async (route) => {
    if (lost) {
      await route.continue();
      return;
    }
    lost = true;
    const committed = await route.fetch();
    expect(committed.ok()).toBe(true);
    await route.abort("failed");
  });
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]+$/);
  await expect(workflowTree.getByRole("link", { name: "Updated team guide", exact: true })).toBeVisible();
  await expect(workflowTree.getByRole("link", { name: "Team guide", exact: true })).toHaveCount(0);
  await page.goto(`/w/${ws}/updates`);
  const article = page
    .getByRole("link", { name: /Updated team guide.*Unread/ })
    .first();
  await expect(article).toBeVisible();
  const marked = page.waitForResponse(
    (r) => r.url().endsWith("/read") && r.request().method() === "POST",
  );
  await article.click();
  expect((await marked).status()).toBe(204);
  await expect(
    page
      .getByRole("article")
      .getByText("New workflow: check, review, apply, and read."),
  ).toBeVisible();
  await page.goto(`/w/${ws}/updates`);
  const readArticle = page
    .getByRole("link", { name: /^Updated team guide/ })
    .first();
  await expect(readArticle).toBeVisible();
  await expect(readArticle).not.toHaveAccessibleName(/Unread/);
  const wrong = await stageReadingFolder(request, {
    workspaceId: ws,
    sourceId: source,
    sourceName: "Reading workflow",
    fixture: "wrong-folder",
  });
  await page.goto(`/w/${ws}/sources/imports/${wrong}`);
  await expect(
    page.getByRole("button", { name: "Apply changes" }),
  ).toBeDisabled();
  const bypass = await request.post(`/api/source-imports/${wrong}/apply`, {
    data: {},
  });
  expect((await bypass.json()).error.code).toBe(
    "IMPORT_RISK_CONFIRMATION_REQUIRED",
  );
  await page
    .getByRole("textbox", { name: "Confirm source name" })
    .fill("Reading workflow");
  await expect(
    page.getByRole("button", { name: "Apply changes" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]+$/);
  // The run page words each recorded change; the stored code never reaches the reader.
  await expect(
    page.getByText("Archived", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("ARCHIVED", { exact: true })).toHaveCount(0);
});
