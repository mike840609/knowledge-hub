import { expect, test } from "@playwright/test";

// Size the whole context so the new tab gets the same phone viewport.
test.use({ viewport: { width: 360, height: 740 } });

test("a visitor can read both notices before signing in without forwarding a share destination", async ({ page, context }) => {
  await page.goto("/login?returnTo=%2Fs%2Fprivate-token%2Fopen");
  const link = page.getByRole("link", { name: /Privacy and data/ });
  await expect(link).toHaveAttribute("href", "/privacy");
  await expect(link).toHaveAttribute("rel", /noreferrer/);
  const [notice] = await Promise.all([context.waitForEvent("page"), link.click()]);
  await expect(notice.getByRole("heading", { name: "Privacy and data" })).toBeVisible();
  // The app's spacing scale is restricted. Check that padding and section
  // margins actually compile for the narrow reading layout.
  await expect(notice.locator("main")).not.toHaveCSS("padding-top", "0px");
  await expect(notice.locator("section + section").first()).not.toHaveCSS("margin-top", "0px");
  await expect(notice.getByText(/24 hours/)).toBeVisible();
  await expect(notice.getByText(/Hub identifiers/)).toBeVisible();
  await expect(notice.getByText(/type DELETE/)).toBeVisible();
  expect(await notice.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(notice.locator("main")).not.toContainText("private-token");
  expect(await notice.evaluate(() => document.referrer)).toBe("");
  const contact = await notice.getByRole("link", { name: /private contact/ }).getAttribute("href");
  expect(contact).toContain("/issues/new?");
  expect(contact).not.toContain("private-token");
  await notice.getByRole("link", { name: "繁體中文" }).click();
  await expect(notice.getByRole("heading", { name: "隱私與資料" })).toBeVisible();
  await expect(notice.getByText(/Google 帳號與本機原始檔/)).toBeVisible();
  await expect(notice.getByText(/Hub 識別碼/)).toBeVisible();
  expect(await notice.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await notice.setViewportSize({ width: 1360, height: 850 });
  await expect(notice.locator("main")).not.toHaveCSS("max-width", "none");
  await notice.close();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});
