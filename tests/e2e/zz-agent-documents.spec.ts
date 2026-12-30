import { urlCode } from "../fixtures/url";
import { expect, test } from "./fixtures/test";
import { phase3Origin, phase3UserId } from "./fixtures/phase3-identities";
import { openReviewDiscussions, selectPassage } from "./fixtures/document-review";
import { ROUND_TRIP, editBodyThenHeading, openEditor, readerTitle } from "./fixtures/document-composer";
import type { APIRequestContext } from "@playwright/test";

/**
 * Agent documents design §7: the whole loop. An agent uploads a document with its export token, the owner shares it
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

test("an agent uploads a document, a named reviewer comments, the agent reads it back and updates, and revocation closes the loop", async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = phase3Origin("reviewOwner"), reviewer = phase3Origin("nonCreator");
  const ownerWorkspace = await personalWorkspace(request, owner);
  const reviewerWorkspace = await personalWorkspace(request, reviewer); // also provisions the reviewer, who must exist to be named
  const suffix = Date.now().toString(36);
  const title = `Agent document ${suffix}`;
  const renamed = `${title} renamed`;
  const label = `document laptop ${suffix}`;
  const doc = (heading: string, body: string) => `# ${heading}\n\n${body}\n`;
  const FIRST = "A 😀 **bold** passage to review.";
  const SECOND = "A 😀 **bold** passage to review, agent revision.";
  const COMMENT = `Reviewer note ${suffix}`;

  // 1. The owner creates a binding on the Agents page; the token is shown once.
  await page.goto(`${owner}/w/${ownerWorkspace}/agents`);
  await expect(page.getByLabel("Label").or(page.getByRole("button", { name: "Add a machine" }))).toBeVisible(ROUND_TRIP);
  if (await page.getByRole("button", { name: "Add a machine" }).isVisible()) await page.getByRole("button", { name: "Add a machine" }).click();
  await page.getByLabel("Label").fill(label);
  await page.getByRole("button", { name: "Create binding" }).click();
  await page.getByRole("button", { name: "Show token" }).click(); // the line is shown masked until then
  const token = /--token (\S+)/.exec(await page.locator("pre").first().innerText())![1];
  const headers = { [TOKEN_HEADER]: token };

  // 2. The agent uploads a document: revision 1, and a relative URL into the owner's My Space.
  const created = await request.post(`${owner}/api/agent/agent-documents`, { headers, data: { filename: "agent-document.md", markdown: doc(title, FIRST) } });
  expect(created.status()).toBe(201);
  const first = (await created.json()) as { documentId: string; sourceId: string; revisionId: string; revisionNo: number; url: string };
  expect(first.revisionNo).toBe(1);
  expect(first.url).toBe(`/w/${ownerWorkspace}/knowledge/${first.sourceId}/${first.documentId}`);

  // 3. The owner opens it and names the reviewer on a share.
  await page.goto(`${owner}${first.url}`);
  await expect(readerTitle(page)).toHaveText(title, ROUND_TRIP);
  // The Source sits under its own "Agent" heading in the Knowledge sidebar, not among the Notes.
  const agentGroup = page.getByRole("group", { name: "Agent", exact: true });
  await expect(agentGroup.getByRole("region", { name: "Agent Documents documents" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Synced folders" })).toHaveCount(0);
  const share = await request.post(`${owner}/api/documents/${first.documentId}/share-links`, { data: { label: "document review", recipients: [phase3UserId("nonCreator")] } });
  expect(share.ok()).toBe(true);
  const link = (await share.json()).link as { path: string; audience: string };
  expect(link.audience).toBe("NAMED");
  const shareToken = link.path.slice("/s/".length);
  const hubShare = `${reviewer}/w/${reviewerWorkspace}/shares/${urlCode(shareToken)}`;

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
  const feedback = await request.get(`${owner}/api/agent/agent-documents?id=${first.documentId}`, { headers });
  expect(feedback.status()).toBe(200);
  const read = (await feedback.json()) as { documentId: string; revisionId: string; threads: unknown[] };
  expect(read.documentId).toBe(first.documentId);
  expect(read.revisionId).toBe(first.revisionId);
  expect(read.threads).toHaveLength(1);
  expect(JSON.stringify(read)).toContain(COMMENT);
  expect(JSON.stringify(read)).not.toContain(token);

  // 6. The agent updates from revision 1: revision 2. The NAMED link shows the current document only; the owner's history keeps revision 1.
  const updated = await request.patch(`${owner}/api/agent/agent-documents`, {
    headers, data: { documentId: first.documentId, expectedCurrentRevisionId: first.revisionId, filename: "agent-document.md", markdown: doc(title, SECOND) },
  });
  expect(updated.status()).toBe(200);
  const second = (await updated.json()) as { revisionId: string; revisionNo: number };
  expect(second.revisionNo).toBe(2);
  await page.goto(hubShare);
  await expect(page.getByText("agent revision.")).toBeVisible(ROUND_TRIP);
  await page.goto(`${owner}${first.url}`);
  // The owner's page hands the server-rendered reader over to the editor, and for a moment both hold the text; the
  // editor is what stays, so read it there.
  await expect(page.getByLabel("Content", { exact: true }).getByText("agent revision.")).toBeVisible(ROUND_TRIP);
  await page.locator("main").getByRole("button", { name: "Details", exact: true }).click();
  await page.getByRole("tab", { name: "History", exact: true }).click();
  const history = page.getByRole("tabpanel", { name: "History" });
  await expect(history.getByText("Revision 1", { exact: true })).toBeVisible(ROUND_TRIP);
  await expect(history.getByText("Revision 2 (current)", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  // 7. The owner renames it in the Web editor (revision 3); a stale agent update answers 409 and the rename survives.
  const surface = await openEditor(page, `${owner}${first.url}`);
  // The document's title lives in its metadata, so the editor shows a Title field and that field renames it.
  await expect(surface).toBeEditable();
  await editBodyThenHeading(page, surface); // a body edit too, so the reviewer's page shows that revision 3 is current
  await page.locator("main").getByLabel("Title", { exact: true }).fill(renamed);
  await surface.press("ControlOrMeta+Enter");
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await expect(page).not.toHaveURL(/\/edit$/, ROUND_TRIP);
  await expect(readerTitle(page)).toHaveText(renamed, ROUND_TRIP);
  const stale = await request.patch(`${owner}/api/agent/agent-documents`, {
    headers, data: { documentId: first.documentId, expectedCurrentRevisionId: second.revisionId, filename: "agent-document.md", markdown: doc(title, "Stale agent text that must not land.") },
  });
  expect(stale.status()).toBe(409);
  expect((await stale.json()).error.code).toBe("REVISION_CONFLICT");
  await page.reload();
  await expect(readerTitle(page)).toHaveText(renamed, ROUND_TRIP);
  await expect(page.getByText("Stale agent text")).toHaveCount(0);
  await page.goto(hubShare);
  await expect(page.getByText(/agent revision\. typed/)).toBeVisible(ROUND_TRIP);
  await expect(page.getByText("Stale agent text")).toHaveCount(0);

  // A single selection reads two revisions in the requested order without including the review.
  const companion = await request.post(`${owner}/api/agent/agent-documents`, {
    headers, data: { agent: "codex", filename: "companion.md", markdown: doc(`Companion ${suffix}`, "Second selected document.") },
  });
  expect(companion.status()).toBe(201);
  const companionId = (await companion.json()).documentId;
  const selection = `${owner}/api/agent/documents?ref=${companionId}&ref=${first.documentId}`;
  const batch = await request.get(selection, { headers });
  expect(batch.status()).toBe(200);
  const { documentIds, markdown } = await batch.json();
  expect(documentIds).toEqual([companionId, first.documentId]);
  expect(markdown).toContain("Second selected document.");
  expect(markdown).toContain(renamed);
  expect(markdown.indexOf("Second selected document.")).toBeLessThan(markdown.indexOf(renamed));
  expect(markdown).not.toContain(COMMENT);

  // 8. Revoking the binding closes every verb.
  await page.goto(`${owner}/w/${ownerWorkspace}/agents`);
  const bindingRow = page.getByRole("list", { name: "Bindings" }).getByRole("listitem").filter({ hasText: label });
  await bindingRow.getByRole("button", { name: `Actions for ${label}` }).click();
  await page.getByRole("menuitem", { name: "Revoke" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(bindingRow).toContainText("Revoked", ROUND_TRIP);
  expect((await request.post(`${owner}/api/agent/agent-documents`, { headers, data: { filename: "after.md", markdown: doc("After", "x") } })).status()).toBe(401);
  expect((await request.patch(`${owner}/api/agent/agent-documents`, {
    headers, data: { documentId: first.documentId, expectedCurrentRevisionId: second.revisionId, filename: "agent-document.md", markdown: doc(title, "x") },
  })).status()).toBe(401);
  expect((await request.get(`${owner}/api/agent/agent-documents?id=${first.documentId}`, { headers })).status()).toBe(401);
  expect((await request.get(selection, { headers })).status()).toBe(401);

  // 9. The Agents page lists the skills by flow, draws the document cycle in its own section without repeating the skills, says writes are bounded, and its description names no agent.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible(ROUND_TRIP);
  const skillCommands = page.locator("section").filter({ has: page.getByRole("heading", { name: "Skills", exact: true }) }).getByRole("listitem").locator("code");
  await expect(skillCommands).toHaveText(["/hub-search", "/hub-read", "/hub-export", "/hub-push", "/hub-feedback", "/hub-revise"]);
  await expect(page.getByRole("list", { name: "Work on a document", exact: true }).locator("code")).toHaveText(["/hub-push", "/hub-feedback", "/hub-revise"]);
  const tabs = page.getByRole("tablist", { name: "How to run a skill" });
  await page.evaluate(() => document.fonts.ready);
  expect(await tabs.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const cycle = page.getByRole("region", { name: "How to work on a document" });
  await page.getByRole("tab", { name: "Codex", exact: true }).click();
  await expect(cycle.getByRole("img", { name: "The document cycle: 1 $hub-push" })).toBeVisible();
  await expect(cycle).toContainText("Repeat $hub-push to save the revision.");
  await expect(skillCommands).toHaveText(["$hub-search", "$hub-read", "$hub-export", "$hub-push", "$hub-feedback", "$hub-revise"]);
  await page.getByRole("tab", { name: "Claude Code / OpenCode" }).click();
  // The cycle section draws the order and lists no skill again: summaries and access live in Skills only.
  await expect(cycle.getByRole("img", { name: /^The document cycle: 1 \/hub-push/ })).toBeVisible();
  await expect(cycle.getByRole("listitem")).toHaveCount(0);
  await expect(cycle).toContainText("share it in the Hub");
  await expect(page.getByText("Repeat /hub-push to save the revision.")).toBeVisible();
  // In a narrow desktop column the search command may wrap, but not between the two hyphens.
  await page.getByRole("tab", { name: "Terminal", exact: true }).click();
  const command = skillCommands.first();
  await expect(command).toHaveText("kh search <words> [--tasks] [--json]");
  for (const flag of ["[--tasks]", "[--json]"]) {
    const option = command.getByText(flag, { exact: true });
    await expect(option).toBeVisible();
    expect(await option.evaluate(el => el.getClientRects().length)).toBe(1);
  }
  // Its own section lists the agent's documents and links to the Source they live in.
  const agentDocs = page.locator("section").filter({ has: page.getByRole("heading", { name: "Agent documents", exact: true }) });
  await expect(agentDocs.getByRole("link", { name: "View all agent documents" })).toHaveAttribute("href", new RegExp(`/w/${ownerWorkspace}/sources/${first.sourceId}$`));
  await expect(agentDocs.getByRole("list", { name: "Agent documents" }).getByRole("link").filter({ hasText: renamed })).toHaveAttribute("href", new RegExp(`/w/${ownerWorkspace}/knowledge/${first.sourceId}/${first.documentId}$`));
  await expect(page.getByText("Agents write documents only in Agent Documents, and reach only this My Space.")).toBeVisible();
  const description = page.getByText("Let your AI agent search and read My Space, save finished tasks to it, and push documents for review.");
  await expect(description).toBeVisible();
  expect(await description.innerText()).not.toMatch(/claude|opencode|codex|gpt|cursor/i);
});
