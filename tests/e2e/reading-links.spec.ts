import { expect, test, type Locator, type Page } from "./fixtures/test";
import { phase3UnconfiguredOrigin } from "./fixtures/phase3-identities";
import { openPalette } from "./fixtures/palette";

/**
 * Creates documents in the E2E user's own My Space. Specs still share one
 * database and run serially; root routing now accepts a populated My Space.
 * Other graph/layout fixtures still require care before parallelizing.
 */

// Same budget and reasoning as phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/** Creates a document in the E2E user's own My Space and returns where it is. */
async function createMySpaceDocument(page: Page, title: string, body: string): Promise<{ workspaceId: string; url: string }> {
  const navigation = await page.request.get("/api/workspaces");
  expect(navigation.ok()).toBe(true);
  const workspaceId = (await navigation.json()).items.find((workspace: { type: string }) => workspace.type === "PERSONAL").id as string;
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown: body } });
  expect(response.status()).toBe(201);
  const created = await response.json() as { sourceId: string; documentId: string };
  return { workspaceId, url: new URL(`/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`, response.url()).href };
}

/**
 * A document page arrives as a server-rendered copy, and the rendered editor replaces it when its script
 * loads. A press spanning that moment once went down on one element and up on another, the browser clicked
 * neither, and a link pressed as the page settled opened nothing (CI, where the script landed mid-click).
 * Holding back the editor's script puts the replacement inside the press, on cue.
 */
async function openWithEditorHeld(page: Page, url: string, linkName: string) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/_next/static/chunks/**", async route => {
    const response = await route.fetch();
    const body = await response.text();
    // The rendered editor's own chunk: the only one with this label of its code-block control.
    if (body.includes("Done editing code")) await held;
    await route.fulfill({ response, body });
  });
  await page.goto(url);
  const editor = page.locator('article[data-review-document=""]');
  const link = page.locator("article").first().getByRole("link", { name: linkName });
  await expect(link).toBeVisible();
  await expect(editor).toHaveCount(0);
  // Hydrated, so a press reaches React rather than the browser's own link handling.
  await expect.poll(() => link.evaluate(anchor => Object.keys(anchor).some(key => key.startsWith("__reactProps")))).toBe(true);
  async function pressAcrossTakeover(target: Locator) {
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    release();
    await expect(page.locator(".ProseMirror")).toBeAttached(ROUND_TRIP);
    // The editor is built; leave it the moment it took to replace the copy, with the button still down.
    await page.waitForTimeout(500);
    await page.mouse.up();
  }
  return { editor, link, pressAcrossTakeover };
}

test.describe("wikilinks and backlinks in My Space", () => {
  test("a link to a document shows its title and opening on hover, asked for only then", async ({ page }) => {
    const stamp = Date.now();
    const targetTitle = `Previewed Note ${stamp}`;
    await createMySpaceDocument(page, targetTitle, "# Opening\n\nThe first words of the target.\n\n```js\nnotShown()\n```");
    const source = await createMySpaceDocument(page, `Previewing Note ${stamp}`, `See [[${targetTitle}]] for the details.`);
    const asked: string[] = [];
    page.on("request", (request) => { if (new URL(request.url()).pathname.endsWith("/preview")) asked.push(request.url()); });

    await page.goto(source.url);
    // Measure hover on the settled reader: editor takeover replaces the stand-in's tooltip root.
    // Presses spanning takeover are covered separately below.
    await expect(page.locator(".ProseMirror")).toBeVisible(ROUND_TRIP);
    const link = page.locator("article").first().getByRole("link", { name: targetTitle, exact: true });
    await expect(link).toBeVisible();
    expect(asked).toHaveLength(0);

    await link.hover();
    await expect(page.getByText("Opening The first words of the target.", { exact: true })).toBeVisible(ROUND_TRIP);
    await expect(page.getByText("notShown")).toHaveCount(0);
    expect(asked).toHaveLength(1);
  });

  test("a wikilink reaches its document, a missing one is marked, and the target lists what links to it", async ({ page }) => {
    const stamp = Date.now();
    const targetTitle = `Target Note ${stamp}`;
    const sourceTitle = `Source Note ${stamp}`;
    const target = await createMySpaceDocument(page, targetTitle, "The target document.");
    const source = await createMySpaceDocument(
      page,
      sourceTitle,
      `Intro line.\n\nSee [[${targetTitle}]] for the details, and [[No Such Note ${stamp}]] which does not exist yet.\n\nAlso [[${targetTitle}|the alias]].`,
    );

    await page.goto(source.url);

    // The server-rendered copy is replaced when the editor's script lands. A
    // click that spans that swap goes to neither element (CI saw it as "opened
    // nothing"), so wait for the editor before any link is pressed.
    await expect(page.locator(".ProseMirror")).toBeVisible(ROUND_TRIP);

    // The source document: one link that goes somewhere, one that is marked, one with an alias.
    const article = page.locator("article").first();
    const link = article.getByRole("link", { name: targetTitle, exact: true });
    await expect(link).toBeVisible();
    await expect(article.getByRole("link", { name: "the alias" })).toBeVisible();
    const missing = article.locator("[data-unresolved-link]");
    await expect(missing).toHaveCount(1);
    // The E2E user may write here, so the broken link is also the way to make its document: a link to the
    // new-document form and to nothing in the workspace (zz-create-from-link.spec.ts follows it).
    await expect(missing).toHaveAttribute("title", `No document titled “No Such Note ${stamp}” in this workspace. Create it.`);
    await expect(article.getByRole("link", { name: `No Such Note ${stamp}` })).toHaveAttribute("href", /\/knowledge\/new\?title=/);

    // Following it lands on the target, whose footer says who links here and where.
    await link.click();
    await expect(page).toHaveURL(target.url, ROUND_TRIP);
    const footer = page.locator("[data-backlinks]");
    await expect(footer.getByRole("heading", { name: "Linked from 1 document" })).toBeVisible(ROUND_TRIP);
    const backlink = footer.getByRole("link", { name: new RegExp(sourceTitle) });
    await expect(backlink).toContainText("×2");
    await expect(backlink).toContainText(`See ${targetTitle} for the details`);
    await backlink.click();
    await expect(page).toHaveURL(source.url, ROUND_TRIP);
  });

  test("the inspector's Links tab shows backlinks, outgoing and unresolved, and the palette opens it", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const stamp = Date.now();
    const targetTitle = `Hub Note ${stamp}`;
    const otherTitle = `Other Note ${stamp}`;
    const target = await createMySpaceDocument(page, targetTitle, `Links out to [[${otherTitle}]] and [[Ghost ${stamp}]].`);
    await createMySpaceDocument(page, otherTitle, `Back to [[${targetTitle}]].`);
    await page.goto(target.url);

    // Opened from the command palette rather than by clicking the tab.
    await (await openPalette(page)).fill("backlinks");
    await page.getByRole("option", { name: /Show backlinks/ }).click();

    const links = page.getByRole("tab", { name: "Links", selected: true });
    await expect(links).toBeVisible();
    const backlinks = page.locator('[data-links-section="backlinks"]');
    await expect(backlinks).toContainText(otherTitle);
    await expect(backlinks).toContainText(`Back to ${targetTitle}`);
    await expect(page.locator('[data-links-section="outgoing"]')).toContainText(otherTitle);
    const unresolved = page.locator('[data-links-section="unresolved"]');
    await expect(unresolved).toContainText(`Ghost ${stamp}`);
  });

  test("the header says what links here, and its chip opens the Links tab", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const stamp = Date.now();
    const hubTitle = `Chip Hub ${stamp}`;
    const leafTitle = `Chip Leaf ${stamp}`;
    const hub = await createMySpaceDocument(page, hubTitle, "Linked to from the leaf.");
    const leaf = await createMySpaceDocument(page, leafTitle, `Points at [[${hubTitle}]].`);
    const lone = await createMySpaceDocument(page, `Chip Lone ${stamp}`, "Nothing links here and it links nowhere.");

    // No links, no chip: the header is not asked to announce nothing.
    await page.goto(lone.url);
    await expect(page.locator("article").first()).toBeVisible(ROUND_TRIP);
    await expect(page.getByRole("button", { name: /backlinks?|outgoing links?/ })).toHaveCount(0);

    // A document that only links out still says so, so its neighbourhood can be found.
    await page.goto(leaf.url);
    await expect(page.getByRole("button", { name: "1 outgoing link" })).toBeVisible(ROUND_TRIP);

    // One that is linked to says how many link in, and the chip opens the inspector on Links.
    await page.goto(hub.url);
    // By role, which sees what a reader can — the raw DOM can hold a hidden duplicate (see phase5-authoring).
    const chip = page.getByRole("button", { name: "1 backlink" });
    await expect(chip).toBeVisible(ROUND_TRIP);
    await expect(async () => {
      await chip.click();
      await expect(page.getByRole("tab", { name: "Links", selected: true })).toBeVisible({ timeout: 1_000 });
    }).toPass(ROUND_TRIP);
    await expect(page.locator('[data-links-section="backlinks"]')).toContainText(leafTitle);

    // The request was answered once: having chosen History since, the reader is not sent back to Links.
    await page.getByRole("tab", { name: "History" }).click();
    await page.getByRole("button", { name: "Close details" }).click();
    await page.getByRole("button", { name: "Details" }).first().click();
    await expect(page.getByRole("tab", { name: "History", selected: true })).toBeVisible();
  });

  test("the inspector opens on the tab the reader last used, after a reload and on the next document", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const stamp = Date.now();
    const oneTitle = `Memory One ${stamp}`;
    const twoTitle = `Memory Two ${stamp}`;
    const two = await createMySpaceDocument(page, twoTitle, "The second document.");
    const one = await createMySpaceDocument(page, oneTitle, `Points at [[${twoTitle}]].`);

    // The header button is server-rendered and can be pressed a moment before it does anything.
    const openDetails = async (tab: string) => {
      await expect(async () => {
        await page.getByRole("button", { name: "Details" }).first().click();
        await expect(page.getByRole("tab", { name: tab, selected: true })).toBeVisible({ timeout: 1_000 });
      }).toPass(ROUND_TRIP);
    };

    // Nothing remembered yet: Details. Choosing History and closing keeps it.
    await page.goto(one.url);
    await openDetails("Details");
    await page.getByRole("tab", { name: "History" }).click();
    await page.getByRole("button", { name: "Close details" }).click();

    // An arrangement, so it survives a reload...
    await page.reload();
    await openDetails("History");

    // ...and follows the reader to the next document.
    await page.goto(two.url);
    await openDetails("History");

    // A tab asked for by name still wins over the one remembered.
    await page.getByRole("button", { name: "1 backlink" }).click();
    await expect(page.getByRole("tab", { name: "Links", selected: true })).toBeVisible();
  });

  test("a rename leaves the old name unresolved and the new one resolves", async ({ page }) => {
    const stamp = Date.now();
    const oldTitle = `Before Rename ${stamp}`;
    const newTitle = `After Rename ${stamp}`;
    const renamed = await createMySpaceDocument(page, oldTitle, "content");
    const linker = await createMySpaceDocument(page, `Renamer ${stamp}`, `Points at [[${oldTitle}]].`);
    await page.goto(linker.url);
    await expect(page.locator("article").first().getByRole("link", { name: oldTitle })).toBeVisible();

    await page.goto(`${renamed.url}/edit`);
    // `main form` + first(): the repo's convention for the editor (see phase5-authoring) —
    // a route transition can leave a hidden duplicate of the form, and a bare label matches both.
    const editorForm = page.locator("main");
    await editorForm.getByLabel("Title", { exact: true }).fill(newTitle);
    await expect(page.getByRole("region", { name: "Document content", exact: true }).locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
    await expect(page).toHaveURL(renamed.url, ROUND_TRIP);

    // Nothing about the linking document was written, and what it points at changed.
    await page.goto(linker.url);
    await expect(page.locator("article").first().locator("[data-unresolved-link]")).toHaveCount(1);
    // It no longer goes to the renamed document. (For someone who may write, what is left is the way to make
    // a document of the old name: a link to the new-document form, and to nothing in the workspace.)
    const article = page.locator("article").first();
    await expect(article.locator(`a[href$="${new URL(renamed.url).pathname}"]`)).toHaveCount(0);
    await expect(article.getByRole("link", { name: oldTitle })).toHaveAttribute("href", /\/knowledge\/new\?title=/);
  });

  test("a heading in a link lands on that heading", async ({ page }) => {
    const stamp = Date.now();
    const targetTitle = `Anchored ${stamp}`;
    const target = await createMySpaceDocument(page, targetTitle, `Intro.\n\n## Setup\n\n${"filler paragraph\n\n".repeat(60)}## Local Setup\n\nHere.`);
    const linker = await createMySpaceDocument(page, `Anchor Linker ${stamp}`, `Go to [[${targetTitle}#Local Setup|the setup]].`);
    await page.goto(linker.url);
    // Same takeover race as above: the swap out of the server copy would eat the click.
    await expect(page.locator(".ProseMirror")).toBeVisible(ROUND_TRIP);
    await page.locator("article").first().getByRole("link", { name: "the setup" }).click();
    await expect(page).toHaveURL(`${target.url}#local-setup`, ROUND_TRIP);
    await expect(page.locator("#local-setup:visible")).toBeInViewport(ROUND_TRIP);
  });

  test("shortcut metadata arriving during a heading navigation does not discard that navigation", async ({ page }) => {
    const stamp = Date.now();
    const title = `Deferred Anchor ${stamp}`;
    const target = await createMySpaceDocument(page, title, "Intro.\n\n## Local Setup\n\nHere.");
    const linker = await createMySpaceDocument(page, `Deferred Linker ${stamp}`, `Go to [[${title}#Local Setup|the setup]].`);
    let releaseMetadata!: () => void;
    const metadataHeld = new Promise<void>(resolve => { releaseMetadata = resolve; });
    const linkerId = new URL(linker.url).pathname.split("/").at(-1)!;
    const isLinkerMetadata = (url: URL) =>
      url.pathname.endsWith("/sidebar-shortcuts") && !!url.searchParams.get("ids")?.split(",").includes(linkerId);
    let metadataRequested = false;
    await page.route(isLinkerMetadata, async route => {
      metadataRequested = true;
      await metadataHeld;
      await route.continue();
    });
    let releaseNavigation!: () => void;
    const navigationHeld = new Promise<void>(resolve => { releaseNavigation = resolve; });
    let navigationStarted!: () => void;
    const started = new Promise<void>(resolve => { navigationStarted = resolve; });
    await page.route(url => url.pathname === new URL(target.url).pathname && url.searchParams.has("_rsc"), async route => {
      navigationStarted(); await navigationHeld; await route.continue();
    });
    try {
      await page.goto(linker.url);
      await expect(page.locator(".ProseMirror")).toBeVisible(ROUND_TRIP);
      // The lazy tree records this visit after the editor can already be visible.
      // Starting navigation earlier can skip the very request this test needs.
      await expect.poll(() => metadataRequested, ROUND_TRIP).toBe(true);
      const click = page.locator("article").first().getByRole("link", { name: "the setup" }).click();
      await started;
      const response = page.waitForResponse(response => isLinkerMetadata(new URL(response.url())));
      releaseMetadata(); await (await response).finished();
      // Let the response update the sidebar while the destination is deliberately still pending.
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      releaseNavigation(); await click;
      await expect(page).toHaveURL(`${target.url}#local-setup`, ROUND_TRIP);
      await expect(page.locator("#local-setup:visible")).toBeInViewport(ROUND_TRIP);
    } finally { releaseMetadata(); releaseNavigation(); }
  });

  test("a link pressed before the page has hydrated still opens when the editor takes over", async ({ page }) => {
    const stamp = Date.now();
    const target = await createMySpaceDocument(page, `Early Target ${stamp}`, "The target.");
    const linker = await createMySpaceDocument(page, `Early Linker ${stamp}`, `Go to [[Early Target ${stamp}|the target]].`);
    // Every script waits, so the press goes down on the server's copy before React has attached anything to it.
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/_next/static/chunks/**", async route => { await held; await route.continue(); });
    await page.goto(linker.url, { waitUntil: "commit" });
    const link = page.locator("article").first().getByRole("link", { name: "the target" });
    const box = (await link.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    release();
    await expect(page.locator(".ProseMirror")).toBeAttached(ROUND_TRIP);
    await page.waitForTimeout(500);
    await page.mouse.up();
    await expect(page).toHaveURL(target.url, ROUND_TRIP);
  });

  test("a link pressed while the editor takes over from the server's copy still opens", async ({ page }) => {
    const stamp = Date.now();
    const target = await createMySpaceDocument(page, `Pressed Target ${stamp}`, "The target.");
    const linker = await createMySpaceDocument(page, `Pressed Linker ${stamp}`, `Go to [[Pressed Target ${stamp}|the target]].`);
    const { link, pressAcrossTakeover } = await openWithEditorHeld(page, linker.url, "the target");
    // Focus elsewhere, so the press also moves focus (a blur mid-press must not count as its end).
    await page.getByRole("button", { name: "Search ⌘K" }).focus();
    await pressAcrossTakeover(link);
    await expect(page).toHaveURL(target.url, ROUND_TRIP);
  });

  test("a press that opens nothing still lets the editor take over once it is released", async ({ page }) => {
    const linker = await createMySpaceDocument(page, `Pressed Text ${Date.now()}`, `Plain words.\n\nAnd [[Nowhere ${Date.now()}|a link]].`);
    const { editor, pressAcrossTakeover } = await openWithEditorHeld(page, linker.url, "a link");
    await pressAcrossTakeover(page.locator("article").first().getByText("Plain words.", { exact: true }));
    await expect(editor).toBeVisible(ROUND_TRIP);
  });
});

test.describe("a shared document does not resolve links", () => {
  test.skip(!process.env.KM_PHASE3_APP_ROOT && process.env.KM_E2E_UNCONFIGURED_SERVER !== "true", "Run npm run test:e2e to provision the no-sign-in origin.");

  test("[[wikilinks]] on a /s/:token page read as text, with no link into the workspace", async ({ page, context, playwright }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const stamp = Date.now();
    const neighbour = `Neighbour ${stamp}`;
    await createMySpaceDocument(page, neighbour, "a neighbour that exists");
    const shared = await createMySpaceDocument(page, `Shared With Links ${stamp}`, `Reads [[${neighbour}]] and [[Nothing ${stamp}]] and [rel](../rel.md).`);

    await page.goto(shared.url);
    await page.locator("main").getByRole("button", { name: "Share link…" }).click();
    const dialog = page.getByRole("dialog", { name: "Share link" });
    await dialog.getByRole("button", { name: "Create share link" }).click();
    const item = dialog.locator("[data-share-link]").first();
    await expect(item).toBeVisible(ROUND_TRIP);
    const path = await item.getAttribute("data-share-link");

    const reader = await playwright.request.newContext({ baseURL: phase3UnconfiguredOrigin() });
    try {
      const html = await (await reader.get(path!)).text();
      expect(html).toContain(neighbour);
      expect(html).toContain(`Nothing ${stamp}`);
      // Text, not a link into a workspace the reader cannot open, and no
      // statement about which of these documents exist.
      expect(html).not.toContain("/w/");
      expect(html).not.toContain("data-unresolved-link");
      expect(html).not.toContain('href="../rel.md"');
    } finally {
      await reader.dispose();
    }
  });
});
