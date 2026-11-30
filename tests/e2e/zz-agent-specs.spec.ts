import { expect, test } from "./fixtures/test";
import { phase3Origin, phase3UserId } from "./fixtures/phase3-identities";
import { openReviewDiscussions, selectPassage } from "./fixtures/document-review";
import { ROUND_TRIP, editBodyThenHeading, openEditor, readerTitle } from "./fixtures/document-composer";
import type { APIRequestContext } from "@playwright/test";

/**
 * Agent specs design §7: the whole loop. An agent uploads a spec with its export token, the owner shares it
 * with a named reviewer, the reviewer comments on a passage, the agent reads that discussion back and
 * uploads a revision, an edit made in the Web editor survives a stale agent update, and revoking the
 * binding closes every verb. The agent is a plain `request` carrying only the token header.
 */
const TOKEN_HEADER = "x-knowledge-hub-export-token";

async function personalWorkspace(request: APIRequestContext, origin: string): Promise<string> {
  const response = await request.get(`${origin}/api/workspaces`);
  expect(response.ok()).toBe(true);
  return (await response.json()).items.find((item: { type: string }) => item.type === "PERSONAL").id;
}

test("an agent uploads a spec, a named reviewer comments, the agent reads it back and updates, and revocation closes the loop", async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = phase3Origin("reviewOwner"), reviewer = phase3Origin("nonCreator");
  const ownerWorkspace = await personalWorkspace(request, owner);
  const reviewerWorkspace = await personalWorkspace(request, reviewer); // also provisions the reviewer, who must exist to be named
  const suffix = Date.now().toString(36);
  const title = `Agent spec ${suffix}`;
  const renamed = `${title} renamed`;
  const label = `spec laptop ${suffix}`;
  const spec = (heading: string, body: string) => `# ${heading}\n\n${body}\n`;
  const FIRST = "A 😀 **bold** passage to review.";
  const SECOND = "A 😀 **bold** passage to review, agent revision.";
  const COMMENT = `Reviewer note ${suffix}`;

  // 1. The owner creates a binding on the Agents page; the token is shown once.
  await page.goto(`${owner}/w/${ownerWorkspace}/agents`);
  await expect(page.getByLabel("Label").or(page.getByRole("button", { name: "Add a machine" }))).toBeVisible(ROUND_TRIP);
  if (await page.getByRole("button", { name: "Add a machine" }).isVisible()) await page.getByRole("button", { name: "Add a machine" }).click();
  await page.getByLabel("Label").fill(label);
  await page.getByRole("button", { name: "Create binding" }).click();
  const token = /--token (\S+)/.exec(await page.locator("pre").innerText())![1];
  const headers = { [TOKEN_HEADER]: token };

  // 2. The agent uploads a spec: revision 1, and a relative URL into the owner's My Space.
  const created = await request.post(`${owner}/api/agent/specs`, { headers, data: { filename: "agent-spec.md", markdown: spec(title, FIRST) } });
  expect(created.status()).toBe(201);
  const first = (await created.json()) as { documentId: string; sourceId: string; revisionId: string; revisionNo: number; url: string };
  expect(first.revisionNo).toBe(1);
  expect(first.url).toBe(`/w/${ownerWorkspace}/knowledge/${first.sourceId}/${first.documentId}`);

  // 3. The owner opens it and names the reviewer on a share.
  await page.goto(`${owner}${first.url}`);
  await expect(readerTitle(page)).toHaveText(title, ROUND_TRIP);
  const share = await request.post(`${owner}/api/documents/${first.documentId}/share-links`, { data: { label: "spec review", recipients: [phase3UserId("nonCreator")] } });
  expect(share.ok()).toBe(true);
  const link = (await share.json()).link as { path: string; audience: string };
  expect(link.audience).toBe("NAMED");
  const shareToken = link.path.slice("/s/".length);
  const hubShare = `${reviewer}/w/${reviewerWorkspace}/shares/${shareToken}`;

  // 4. The reviewer selects a passage and comments; the owner's Inbox shows it.
  await page.goto(`${reviewer}/s/${shareToken}/open`);
  await expect(page).toHaveURL(hubShare, ROUND_TRIP);
  await openReviewDiscussions(page);
  await selectPassage(page);
  await page.getByRole("button", { name: "Comment on selection" }).click();
  const composer = page.getByRole("textbox", { name: "Add comment" });
  await composer.click();
  await composer.pressSequentially(COMMENT);
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await expect(page.locator("[data-review-thread]").getByText(COMMENT, { exact: true })).toBeVisible(ROUND_TRIP);
  await page.goto(`${owner}/w/${ownerWorkspace}/inbox`);
  const row = page.getByRole("list", { name: "Inbox discussions" }).getByRole("listitem").filter({ hasText: title });
  await expect(row).toHaveCount(1, ROUND_TRIP);
  await expect(row.first()).toContainText(COMMENT);

  // 5. The agent reads the visible discussion back: the comment, on the current revision, and nothing else.
  const feedback = await request.get(`${owner}/api/agent/specs?id=${first.documentId}`, { headers });
  expect(feedback.status()).toBe(200);
  const read = (await feedback.json()) as { documentId: string; revisionId: string; threads: unknown[] };
  expect(read.documentId).toBe(first.documentId);
  expect(read.revisionId).toBe(first.revisionId);
  expect(read.threads).toHaveLength(1);
  expect(JSON.stringify(read)).toContain(COMMENT);
  expect(JSON.stringify(read)).not.toContain(token);

  // 6. The agent updates from revision 1: revision 2. The NAMED link shows the current document only; the owner's history keeps revision 1.
  const updated = await request.patch(`${owner}/api/agent/specs`, {
    headers, data: { documentId: first.documentId, expectedCurrentRevisionId: first.revisionId, filename: "agent-spec.md", markdown: spec(title, SECOND) },
  });
  expect(updated.status()).toBe(200);
  const second = (await updated.json()) as { revisionId: string; revisionNo: number };
  expect(second.revisionNo).toBe(2);
  await page.goto(hubShare);
  await expect(page.getByText("agent revision.")).toBeVisible(ROUND_TRIP);
  await page.goto(`${owner}${first.url}`);
  await expect(page.getByText("agent revision.")).toBeVisible(ROUND_TRIP);
  await page.locator("main").getByRole("button", { name: "Details", exact: true }).click();
  await page.getByRole("tab", { name: "History", exact: true }).click();
  const history = page.getByRole("tabpanel", { name: "History" });
  await expect(history.getByText("Revision 1", { exact: true })).toBeVisible(ROUND_TRIP);
  await expect(history.getByText("Revision 2 (current)", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  // 7. The owner renames it in the Web editor (revision 3); a stale agent update answers 409 and the rename survives.
  const surface = await openEditor(page, `${owner}${first.url}`);
  // The spec's title lives in its metadata, so the editor shows a Title field and that field renames it.
  await expect(surface).toBeEditable();
  await editBodyThenHeading(page, surface); // a body edit too, so the reviewer's page shows that revision 3 is current
  await page.locator("main").getByLabel("Title", { exact: true }).fill(renamed);
  await surface.press("ControlOrMeta+Enter");
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await expect(page).not.toHaveURL(/\/edit$/, ROUND_TRIP);
  await expect(readerTitle(page)).toHaveText(renamed, ROUND_TRIP);
  const stale = await request.patch(`${owner}/api/agent/specs`, {
    headers, data: { documentId: first.documentId, expectedCurrentRevisionId: second.revisionId, filename: "agent-spec.md", markdown: spec(title, "Stale agent text that must not land.") },
  });
  expect(stale.status()).toBe(409);
  expect((await stale.json()).error.code).toBe("REVISION_CONFLICT");
  await page.reload();
  await expect(readerTitle(page)).toHaveText(renamed, ROUND_TRIP);
  await expect(page.getByText("Stale agent text")).toHaveCount(0);
  await page.goto(hubShare);
  await expect(page.getByText(/agent revision\. typed/)).toBeVisible(ROUND_TRIP);
  await expect(page.getByText("Stale agent text")).toHaveCount(0);

  // 8. Revoking the binding closes every verb.
  await page.goto(`${owner}/w/${ownerWorkspace}/agents`);
  const bindingRow = page.getByRole("list", { name: "Bindings" }).getByRole("listitem").filter({ hasText: label });
  await bindingRow.getByRole("button", { name: `Actions for ${label}` }).click();
  await page.getByRole("menuitem", { name: "Revoke" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(bindingRow).toContainText("Revoked", ROUND_TRIP);
  expect((await request.post(`${owner}/api/agent/specs`, { headers, data: { filename: "after.md", markdown: spec("After", "x") } })).status()).toBe(401);
  expect((await request.patch(`${owner}/api/agent/specs`, {
    headers, data: { documentId: first.documentId, expectedCurrentRevisionId: second.revisionId, filename: "agent-spec.md", markdown: spec(title, "x") },
  })).status()).toBe(401);
  expect((await request.get(`${owner}/api/agent/specs?id=${first.documentId}`, { headers })).status()).toBe(401);

  // 9. The Agents page lists five skills, says writes are bounded, and its description names no agent.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible(ROUND_TRIP);
  await expect(page.locator("section").filter({ has: page.getByRole("heading", { name: "Skills", exact: true }) }).locator("code").filter({ hasText: /^\/hub-/ })).toHaveCount(5);
  await expect(page.getByText("Agents write documents only in Agent Specs, and reach only this My Space.")).toBeVisible();
  const description = page.getByText("Let your AI agent search and read My Space, and save finished tasks to it.");
  await expect(description).toBeVisible();
  expect(await description.innerText()).not.toMatch(/claude|opencode|codex|gpt|cursor/i);
});
