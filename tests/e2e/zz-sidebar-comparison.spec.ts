import { test, expect } from "./fixtures/test";
import { mkdir } from "node:fs/promises";

test("knowledge navigation stays distinct from document content in both themes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/w/0199f100-0000-7000-8000-000000000001/search?q=SWFP");
  await page.locator("a[data-search-result]").first().click();
  const sidebar = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  const search = sidebar.getByRole("button", { name: "Search ⌘K", exact: true });
  const explorer = sidebar.getByRole("complementary", { name: "Knowledge explorer", exact: true });
  // A team has no Home; its page switch starts at Graph.
  const primary = sidebar.getByRole("navigation", { name: "Primary", exact: true });
  await expect(primary.getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
  await expect(primary.getByRole("link", { name: "Graph", exact: true })).toBeVisible();
  await expect(explorer).toBeVisible();
  await expect(explorer).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("region", { name: "Document content" })).toBeVisible();
  const output = process.env.KM_SIDEBAR_SCREENSHOTS;
  if (output) await mkdir(output, { recursive: true });
  for (const theme of ["Light", "Dark"] as const) {
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitemradio", { name: theme, exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
    const selected = explorer.getByRole("treeitem", { selected: true });
    await expect(selected).toBeVisible();
    const [navBg, explorerBg, paneBg, selectionBg] = await search.evaluate(element => {
      function surface(node: Element): string {
        const color = getComputedStyle(node).backgroundColor;
        return color === "rgba(0, 0, 0, 0)" && node.parentElement ? surface(node.parentElement) : color;
      }
      const sidebar = element.closest("aside")!;
      return [
        element,
        sidebar.querySelector('[aria-label="Knowledge explorer"]')!,
        document.querySelector('[data-document-pane]')!,
        sidebar.querySelector('[aria-selected="true"]')!,
      ].map(surface);
    });
    expect(navBg).toBe(explorerBg);
    expect(explorerBg).not.toBe(paneBg);
    expect(selectionBg).not.toBe(explorerBg);
    if (theme === "Dark") {
      const brightness = (color: string) => color.match(/\d+/g)!.slice(0, 3).reduce((sum, channel) => sum + Number(channel), 0);
      expect(brightness(explorerBg)).toBeLessThan(brightness(paneBg));
    }
    if (output) await page.screenshot({ path: `${output}/${theme.toLowerCase()}.png`, animations: "disabled" });
  }
});

test("a note keeps its reading position across hydration in both sidebar modes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/w/0199f100-0000-7000-8000-000000000001/knowledge/0199f100-0000-7000-8000-000000000101");
  const sidebar = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toBeVisible();

  for (const collapsed of [true, false]) {
    await sidebar.getByRole("button", { name: collapsed ? "Collapse navigation" : "Expand navigation", exact: true }).click();
    const width = collapsed ? 48 : 272;
    await expect(sidebar).toHaveCSS("width", width + "px");

    // Hold hydration until the server-rendered note and the head script have painted.
    let resume!: () => void;
    const gate = new Promise<void>(resolve => { resume = resolve; });
    const chunks = "**/_next/static/**/*.js";
    await page.route(chunks, async route => { await gate; await route.continue(); });
    let before: number;
    try {
      await page.reload({ waitUntil: "commit" });
      await expect(title).toBeVisible();
      await expect(sidebar).toHaveAttribute("data-nav-restoring", "");
      await expect(sidebar).toHaveCSS("width", width + "px");
      before = await title.evaluate(el => el.getBoundingClientRect().left);
    } finally {
      resume();
    }
    await expect(sidebar).not.toHaveAttribute("data-nav-restoring", "");
    await expect(sidebar).toHaveCSS("width", width + "px");
    expect(await title.evaluate(el => el.getBoundingClientRect().left)).toBe(before);
    await page.unroute(chunks);
  }
});
