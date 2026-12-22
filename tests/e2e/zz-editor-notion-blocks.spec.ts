import { expect, test, type Page } from "./fixtures/test";
import { personalWorkspaceId as mySpace } from "./fixtures/my-space";

// Server-bound assertions only; see the note in phase5-authoring.spec.ts.
const ROUND_TRIP = { timeout: 15_000 };

/**
 * Toggle, table, code block and callout, driven the way a person drives them
 * (docs/superpowers/specs/2026-11-15-editor-notion-parity-design.md, decisions 17-20). Each is saved and read back
 * through export, links included. It writes into the E2E user's My Space, so it sorts last for the reasons
 * zz-wikilinks-composer.spec.ts gives.
 */

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const composer = (page: Page) => page.locator("main");

async function createNote(page: Page, workspaceId: string, title: string, markdown: string) {
  const response = await page.request.post(`/api/workspaces/${workspaceId}/documents`, { data: { title, markdown } });
  expect(response.ok()).toBe(true);
  const created = (await response.json()) as { sourceId: string; documentId: string };
  return `/w/${workspaceId}/knowledge/${created.sourceId}/${created.documentId}`;
}

async function openEditor(page: Page, documentUrl: string) {
  await page.goto(documentUrl);
  const surface = composer(page).getByRole("textbox", { name: "Content" });
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.locator("p").first().click();
  await page.keyboard.press("Control+End");
  // ProseMirror learns of a caret the browser moved on `selectionchange`, a task later than the key.
  await page.waitForTimeout(150);
  return surface;
}

async function save(page: Page) {
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  const documentId = new URL(page.url()).pathname.split("/").at(-1);
  const exported = await page.request.get(`/api/documents/${documentId}/export`);
  expect(exported.ok()).toBe(true);
  return exported.text();
}

test.describe("blocks in the rendered editor", () => {
  test("a toggle's chevron shares the summary's line, empty or filled, and Enter goes to the body", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const target = unique("Target");
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Toggle line"), "Start"));
    await page.keyboard.press("Enter");
    await page.keyboard.type("/toggle");
    await page.getByRole("listbox").getByRole("option", { name: /^Toggle(?! heading)/i }).click();
    const summary = surface.locator("summary");
    // The caret is in the summary (the focused element is the editor; the caret says where in it).
    await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("summary") != null || getSelection()?.anchorNode?.nodeName === "SUMMARY")).toBe(true);
    const metrics = () => summary.evaluate((element) => {
      const style = getComputedStyle(element);
      const chevron = getComputedStyle(element, "::before");
      const lineHeight = parseFloat(style.lineHeight);
      const placeholder = getComputedStyle(element, "::after");
      return { height: element.getBoundingClientRect().height, lineHeight, chevronHeight: parseFloat(chevron.height), chevronTop: parseFloat(chevron.top), chevronPosition: chevron.position, placeholderPosition: placeholder.position, placeholderContent: placeholder.content };
    });
    // Empty: the placeholder and the chevron are on the one line the summary has.
    const empty = await metrics();
    expect(empty.height).toBeLessThanOrEqual(empty.lineHeight * 1.2);
    expect(empty.chevronPosition).toBe("absolute");
    expect(empty.placeholderContent).toContain("Details");
    expect(empty.placeholderPosition).toBe("absolute");
    // The chevron box is the first line's height, so it is centred on that line.
    expect(Math.abs(empty.chevronHeight - empty.lineHeight)).toBeLessThanOrEqual(1);
    expect(empty.chevronTop).toBe(0);
    await page.keyboard.type("Project notes");
    const filled = await metrics();
    expect(filled.height).toBeLessThanOrEqual(filled.lineHeight * 1.2);
    // Enter at the end of the summary goes into the body's first line.
    await page.keyboard.press("Enter");
    await page.keyboard.type(`See [[${target}]].`);
    await expect(surface.locator("details [data-details-body]")).toContainText(`See ${target}`);
    await page.screenshot({ path: test.info().outputPath("toggle-line.png") });
    const markdown = await save(page);
    expect(markdown).toContain("<summary>Project notes</summary>");
    expect(markdown).toContain(`[[${target}]]`);
    // Collapsed, then Enter at the end of the summary opens it first.
    await summary.click({ position: { x: 5, y: 8 } });
    await expect(surface.locator("details")).not.toHaveAttribute("open");
    await summary.click({ position: { x: 120, y: 8 } });
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(surface.locator("details")).toHaveAttribute("open", "");
    await page.keyboard.type("!");
    await expect(surface.locator("details [data-details-body] p").first()).toContainText("!");
  });

  test("Tab in the last cell adds a row, Tab elsewhere does not", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const target = unique("Target");
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Table tab"), `| A | B |\n| - | - |\n| one | two |\n\nSee [[${target}]]`));
    await surface.locator("td").first().click();
    await page.keyboard.press("Tab");
    await expect(surface.locator("tr")).toHaveCount(2);
    await page.keyboard.press("Tab");
    await expect(surface.locator("tr")).toHaveCount(3);
    await page.keyboard.type("three");
    await expect(surface.locator("tr").last().locator("td").first()).toHaveText("three");
    await expect(surface.locator("tr").last().locator("td")).toHaveCount(2);
    await page.keyboard.press("Shift+Tab");
    await expect(surface.locator("tr")).toHaveCount(3);
    const markdown = await save(page);
    expect(markdown).toContain("| three");
    expect(markdown).toContain(`[[${target}]]`);
  });

  test("code copied in VS Code pastes as a code block in its language (live code block spec, decision 13)", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const target = unique("Target");
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("VS Code paste"), `See [[${target}]]\n\nIntro`));
    await surface.getByText("Intro", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    // As VS Code puts it on the clipboard: the text, its coloured HTML, and the editor's language.
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "function total(items) {\n  return items.length;\n}\n");
      data.setData("text/html", "<div><span>function total(items) {</span></div>");
      data.setData("vscode-editor-data", JSON.stringify({ version: 1, isFromEmptySelection: false, mode: "javascript" }));
      document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(surface.locator("pre code")).toHaveText("function total(items) {\n  return items.length;\n}");
    await expect(surface.getByRole("combobox", { name: "Language" })).toHaveValue("javascript");
    await expect(surface.locator("pre code .hljs-keyword").first()).toHaveText("function");
    await expect.poll(() => save(page), ROUND_TRIP).toContain("```javascript\nfunction total(items) {\n  return items.length;\n}\n```");
    expect(await save(page)).toContain(`[[${target}]]`);
  });

  test("a new code block starts in the language chosen last (live code block spec, decision 14)", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Last language"), "```js\nfunc main() {}\n```\n\nAfter"));
    const language = surface.getByRole("combobox", { name: "Language" });
    await language.fill("go");
    await language.press("Enter");
    await expect(language).toHaveValue("go");
    // The new language's colours are drawn a moment later (RECOLOUR_AFTER_MS): `func` is a keyword in Go, not in JavaScript.
    await expect(surface.locator("pre code .hljs-keyword", { hasText: "func" })).toBeVisible();
    // Enter took the caret back to the code's one line; the corner marks it there from ProseMirror's own selection.
    const block = surface.locator("[data-caret-first-line]");
    await expect(block).toHaveCount(1);
    await surface.locator("p").last().click();
    // ProseMirror learns of the click on `selectionchange`, a task later: the keys wait until the caret has left the code.
    await expect(block).toHaveCount(0);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("```");
    await page.keyboard.press("Enter");
    await expect(surface.locator("pre:visible")).toHaveCount(2);
    await page.keyboard.type("x := 1");
    await expect(surface.getByRole("combobox", { name: "Language" }).nth(1)).toHaveValue("go");
    await expect.poll(() => save(page), ROUND_TRIP).toContain("```go\nx := 1\n```");
  });

  test("the code block's corner steps aside while the caret is on the line under it", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Code corner"), "Intro\n\n```js\nconst a = 1;\nconst b = 2;\n```\n"));
    const corner = surface.locator("[data-code-corner]");
    const opacity = () => corner.evaluate(element => getComputedStyle(element).opacity);
    await expect.poll(opacity).toBe("1");
    await surface.locator("pre code").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("End");
    await expect.poll(opacity).toBe("0");
    // Pointed at, it comes back for a press; on the next line it is back for good.
    await corner.hover();
    await expect.poll(opacity).toBe("1");
    await page.mouse.move(5, 5);
    await expect.poll(opacity).toBe("0");
    await page.keyboard.press("ArrowDown");
    await expect.poll(opacity).toBe("1");
  });

  test("on a phone the code block's corner sits above the code, in the reader and in the editor", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const line = `const first = "${"x".repeat(80)}";`;
    const url = await createNote(page, workspaceId, unique("Phone code"), `Intro\n\n\`\`\`js\n${line}\nconst b = 2;\n\`\`\`\n`);
    await page.setViewportSize({ width: 390, height: 844 });
    const clear = async () => {
      const corner = (await page.locator("[data-code-corner]").first().boundingBox())!;
      const text = await page.locator("pre code").first().evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects()[0].top;
      });
      return text - (corner.y + corner.height);
    };
    const surface = await openEditor(page, url);
    await expect(surface.locator("[data-code-corner]")).toBeVisible(ROUND_TRIP);
    expect(await clear()).toBeGreaterThanOrEqual(0);
    // The corner covers nothing there, so the caret on the first line does not hide it.
    await surface.locator("pre code").click({ position: { x: 5, y: 5 } });
    await expect(page.locator("[data-code-corner]").first()).toHaveCSS("opacity", "1");
    const created = await page.request.post(`/api/documents/${new URL(url, page.url()).pathname.split("/").at(-1)}/share-links`, { data: { label: "Phone" } });
    expect(created.ok()).toBe(true);
    await page.goto((await created.json()).link.path);
    await expect(page.locator("[data-code-block] [data-code-corner]")).toBeVisible(ROUND_TRIP);
    expect(await clear()).toBeGreaterThanOrEqual(0);
  });

  test("the code block's language field and Tab keys work, with no Edit code to press first", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const target = unique("Target");
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Code language"), `Intro\n\n\`\`\`js\nconst a = 1;\n\`\`\`\n\nSee [[${target}]]`));
    // The block is its code from the start (live code block spec, decisions 1, 4).
    await expect(surface.getByRole("button", { name: "Edit code", exact: true })).toHaveCount(0);
    const language = surface.getByRole("combobox", { name: "Language" });
    await expect(language).toBeVisible();
    await expect(language).toHaveValue("js");
    // Coloured as the reader colours it, while it is the code being edited (decision 2).
    await expect(surface.locator("pre:visible code .hljs-keyword").first()).toHaveText("const");
    // Typed, as Notion's is, and taken on Enter, which returns to the code (decision 8).
    await language.fill("python");
    await language.press("Enter");
    // The caret went back to the code: Tab indents it, and Shift-Tab takes the indent off again.
    const raw = surface.locator("pre:not([data-inline-code-preview] pre) code");
    await raw.click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Tab");
    await expect(raw).toHaveText("  const a = 1;");
    await page.keyboard.press("Shift+Tab");
    await expect(raw).toHaveText("const a = 1;");
    await page.keyboard.press("Tab");
    // Tab stayed in the code block: focus did not leave it.
    await expect(raw).toHaveText("  const a = 1;");
    // A keyboard-only exit: Escape selects the block, which stays its code.
    await page.keyboard.press("Escape");
    await expect(surface.locator(".ProseMirror-selectednode")).toHaveCount(1);
    await expect(raw).toBeVisible();
    await expect(language).toBeVisible();
    let markdown = await save(page);
    expect(markdown).toContain("```python\n  const a = 1;\n```");
    expect(markdown).toContain(`[[${target}]]`);
    await language.fill("Plain text");
    await language.press("Enter");
    markdown = await save(page);
    expect(markdown).toContain("```\n  const a = 1;\n```");
  });

  test("the callout label opens a menu of kinds; Escape closes it before it selects the block", async ({ page }) => {
    const workspaceId = await mySpace(page);
    const target = unique("Target");
    const surface = await openEditor(page, await createNote(page, workspaceId, unique("Callout kind"), `> [!NOTE]\n> Careful with [[${target}]]\n\nAfter`));
    const label = surface.locator(".kh-callout-title button");
    await label.click();
    const menu = page.getByRole("menu", { name: "Callout type" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitemradio")).toHaveText(["Note", "Tip", "Important", "Warning", "Caution"]);
    await expect(menu.getByRole("menuitemradio", { name: "Note" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(label).toBeFocused();
    await expect(surface.locator(".ProseMirror-selectednode")).toHaveCount(0);
    await label.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(menu).toBeHidden();
    await expect(label).toHaveText("Important");
    const markdown = await save(page);
    expect(markdown).toMatch(/\\?\[!IMPORTANT\]/);
    expect(markdown).not.toContain("NOTE");
    expect(markdown).toContain(`[[${target}]]`);
    await page.reload();
    await expect(page.locator("article [data-callout]").first()).toHaveAttribute("data-callout", "important", ROUND_TRIP);
  });
});
