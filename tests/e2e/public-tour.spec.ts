import { expect, test } from "./fixtures/test";

test("the public tour switches between sample screens without workspace requests", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  try {
    await page.goto("/sample-wiki/tour.html");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Three sources");
    await expect(page.getByRole("heading", { name: "Try a sample wiki" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Review an agent draft" })).toBeVisible();
    const hosted = "https://knowledge-hub-pied.vercel.app";
    const nav = page.getByRole("navigation");
    await expect(nav.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/mike840609/knowledge-hub");
    await expect(nav.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", `${hosted}/`);
    await expect(nav.getByRole("link", { name: "Try without an account" })).toHaveAttribute("href", `${hosted}/demo`);
    await expect(page.getByText(/public site.*24 hours/)).toBeVisible();
    await expect(page.getByText(/When comments are enabled/)).toBeVisible();
    await expect(page.getByRole("link", { name: /walkthrough/i })).toHaveAttribute("href",
      "https://github.com/mike840609/knowledge-hub/raw/refs/heads/main/docs/images/2027-01-02-full-editor/full-editor.mp4");
    await expect(page.locator("video, script")).toHaveCount(0);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `${hosted}/sample-wiki/tour.html`);
    for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
      await expect(page.locator(selector)).toHaveAttribute("content", `${hosted}/sample-wiki/tour/sources.png`);
    }
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "2000");
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "1040");
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    const screens = {
      Overview: "sources", Knowledge: "editor", Agent: "agent", "Sync Folder": "folder",
      Focus: "focus", Images: "full-editor-desktop", Graph: "graph", "Dark mode": "dark", Mobile: "full-editor-phone",
    };
    for (const [label, file] of Object.entries(screens)) {
      await page.getByText(label, { exact: true }).click();
      await expect(page.getByRole("radio", { name: label })).toBeChecked();
      const image = page.locator("figure:visible img");
      await expect(image).toHaveAttribute("src", `tour/${file}.png`);
      await expect(image).toHaveAttribute("alt", /\S/);
      await expect(page.locator("figure:visible a")).toHaveAttribute("href", `tour/${file}.png`);
      if (label === "Agent") {
        await expect(page.locator("figure:visible figcaption")).toContainText("$hub-push in Codex or /hub-push in Claude Code or OpenCode");
      }
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(requests.filter(path => path.startsWith("/api/") || path.startsWith("/w/"))).toEqual([]);
  } finally {
    await page.close();
  }
});
