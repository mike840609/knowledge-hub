import { expect, test, type Page } from "./fixtures/test";
import { phase3Origin } from "./fixtures/phase3-identities";
import { createReviewDocument, openReviewDiscussions, selectPassage } from "./fixtures/document-review";
import { projectReviewBlocks } from "../../src/modules/knowledge/domain/review-anchor";

test("owner replies, resolves, reopens and hides first comment without changing Markdown", async ({ page, request }) => {
  const doc = await createReviewDocument(request);
  await page.goto(`${phase3Origin("viewer")}${doc.links[0].path}`);
  await openReviewDiscussions(page);
  await selectPassage(page); await page.getByRole("button", { name: "Comment on selection" }).click();
  await page.getByRole("textbox", { name: "Add comment" }).fill("Secret review comment"); await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await expect(page.getByText("Secret review comment", { exact: true })).toBeVisible();
  await page.goto(doc.href); await openReviewDiscussions(page);
  await expect(page.getByRole("textbox", { name: "Reply", exact: true })).toHaveCount(0);
  // A card is a preview until it is opened; its button is the reply itself.
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await page.getByRole("textbox", { name: "Reply", exact: true }).fill("Owner response"); await page.getByRole("button", { name: "Reply", exact: true }).click();
  // The reply can show in the passage's inline thread and the rail's at once.
  await expect(page.getByText("Owner response", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Resolve", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Reply", exact: true })).toHaveCount(0);
  // Resolved, it leaves the list of what is open; it is under Resolved, and can be opened again from there.
  await expect(page.getByText("Owner response", { exact: true }).filter({ visible: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Filter comments" }).filter({ visible: true }).click(); await page.getByRole("menuitemradio", { name: "Resolved", exact: true }).click();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await page.getByRole("button", { name: "Filter comments" }).filter({ visible: true }).click(); await page.getByRole("menuitemradio", { name: "Open", exact: true }).click(); await expect(page.getByRole("button", { name: "Reply", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Comment options", exact: true }).click();
  await page.getByRole("menuitem", { name: "Hide thread", exact: true }).click(); await page.getByRole("button", { name: "Confirm hide", exact: true }).click(); await expect(page.getByText("Hidden from reviewers", { exact: false }).filter({ visible: true })).toBeVisible();
  const response = await request.post(`${phase3Origin("viewer")}/api/share-review/threads/query`, { headers: { Origin: phase3Origin("viewer") }, data: { token: doc.links[1].path.split("/").pop() } });
  const data = await response.json(); expect(data.threads).toEqual([]); expect(JSON.stringify(data)).not.toContain("Secret review comment");
  await expect(page.locator("[data-review-document]")).toContainText("A 😀 bold passage to review.");
});

test("owner moderation survives link revocation and document archive", async ({ page, request }) => {
  const doc = await createReviewDocument(request, "Review this passage.");
  const owner = phase3Origin("reviewOwner"), viewer = phase3Origin("viewer");
  const token = doc.links[0].path.split("/").pop();
  const query = await (await request.post(`${viewer}/api/share-review/threads/query`, { headers: { Origin: viewer }, data: { token } })).json();
  const created = await request.post(`${viewer}/api/share-review/threads`, { headers: { Origin: viewer }, data: { token, expectedRevisionId: query.revisionId, anchor: { schemaVersion: 1, blockPath: [0], blockKind: "paragraph", startUtf16: 0, endUtf16: 6, exact: "Review", prefix: "", suffix: " this passage." }, body: "Retained moderation history", idempotencyKey: crypto.randomUUID() } });
  expect(created.status()).toBe(201);
  const thread = await created.json();
  for (const link of doc.links) expect((await request.post(`${owner}/api/share-links/${link.id}/revoke`)).ok()).toBe(true);
  expect((await request.post(`${owner}/api/documents/${doc.documentId}/archive`)).ok()).toBe(true);
  await page.goto(`${doc.href}?includeArchived=true`);
  await openReviewDiscussions(page);
  await expect(page.getByText("Retained moderation history", { exact: true }).filter({ visible: true })).toBeVisible();
  // A short remark has nothing cut to expand; the card itself opens.
  await page.locator("[data-review-thread]").filter({ visible: true }).getByText("Retained moderation history", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Resolve", exact: true })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Reply", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Comment options", exact: true }).click();
  await page.getByRole("menuitem", { name: "Hide thread", exact: true }).click();
  await page.getByRole("button", { name: "Confirm hide", exact: true }).click();
  // The click starts the write; a read takes no lock and does not wait for it, so ask until it has landed.
  await expect.poll(async () => {
    const moderated = await (await request.get(`${owner}/api/documents/${doc.documentId}/review-threads`)).json();
    return moderated.threads.find((item: { id: string }) => item.id === thread.id)?.visibility;
  }).toBe("HIDDEN");
});

/** A document long enough to scroll, with an outline, and one discussion on a passage well down it. */
async function documentWithDiscussion(request: Parameters<typeof createReviewDocument>[0]) {
  const paragraphs = (from: number) => Array.from({ length: 20 }, (_, i) => `Paragraph ${from + i}: a clear recommendation with enough context for a colleague to review.`).join("\n\n");
  const markdown = `## Alpha\n\n${paragraphs(1)}\n\n## Beta\n\n${paragraphs(21)}\n`;
  const doc = await createReviewDocument(request, markdown);
  const viewer = phase3Origin("viewer");
  const block = projectReviewBlocks(markdown).find((candidate) => candidate.text.startsWith("Paragraph 8:"))!;
  const created = await request.post(`${viewer}/api/share-review/threads`, { headers: { Origin: viewer }, data: {
    token: doc.links[0].path.split("/").pop(), expectedRevisionId: doc.revisionId, idempotencyKey: crypto.randomUUID(), body: "A reviewer's remark",
    anchor: { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 0, endUtf16: 11, exact: block.text.slice(0, 11), prefix: "", suffix: block.text.slice(11, 75) },
  } });
  expect(created.status()).toBe(201);
  return doc;
}

test("a discussion that awaits the owner is open beside its passage when the document is, in the outline's place", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  // Leave a 1216px pane beside the workspace sidebar, below the left-outline breakpoint.
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  const rail = page.getByRole("complementary", { name: "Document comments" });
  const outlineRail = page.getByRole("complementary", { name: "On this page" });
  const marker = page.getByRole("button", { name: "1 comment on passage: Paragraph 8" });

  // Nothing was clicked: someone said something, and the owner has not seen it.
  await expect(rail).toBeVisible();
  const card = rail.locator("[data-review-thread]").filter({ visible: true });
  await expect(card).toContainText("A reviewer's remark");
  await expect(marker).toBeVisible();
  // It did not take the reader anywhere: the page is where it opened.
  expect(await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollTop)).toBe(0);
  // Beside the article, not under it; and level with the passage.
  const article = page.locator("[data-review-document]");
  const passage = article.locator("p").nth(7);
  // The column's margin slides for 120ms as the rail opens, so measure once it has come to rest.
  await expect.poll(async () => {
    const [articleBox, railBox] = [(await article.boundingBox())!, (await rail.boundingBox())!];
    return railBox.x - (articleBox.x + articleBox.width);
  }).toBeGreaterThanOrEqual(-1);
  expect((await rail.boundingBox())!.width).toBe(320);
  const textTop = (element: Element) => { const range = document.createRange(); range.setStart(element.firstChild!, 0); range.setEnd(element.firstChild!, 11); return range.getBoundingClientRect().top; };
  await expect.poll(async () => Math.abs((await card.boundingBox())!.y - await passage.evaluate(textTop))).toBeLessThan(2);
  // The outline gives up its place and is still there, above the article.
  await expect(outlineRail).toBeHidden();
  await expect(page.locator(".kh-outline-inline")).toBeVisible();
  // Nothing is pushed off the side of the pane.
  expect(await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollWidth <= pane.clientWidth)).toBe(true);

  // The rail's own controls are one row: its name, refresh, collapse.
  const rowOf = async (name: string) => { const box = (await rail.getByRole("button", { name }).boundingBox())!; return box.y + box.height / 2; };
  expect(Math.abs(await rowOf("Refresh comments") - await rowOf("Close comments"))).toBeLessThan(2);
  expect(Math.abs(await rowOf("Filter comments") - await rowOf("Close comments"))).toBeLessThan(2);

  await page.getByRole("button", { name: "Close comments" }).click();
  await expect(rail).toBeHidden();
  await expect(outlineRail).toBeVisible();
  // The way back in is in the document's header, beside Edit — so it costs the article no room,
  const entry = page.getByRole("button", { name: "Show comments, 1 comments" });
  await expect(entry).toBeVisible();
  const [entryBox, editBox] = [(await entry.boundingBox())!, (await page.getByRole("button", { name: "Details", exact: true }).boundingBox())!];
  expect(Math.abs(entryBox.y + entryBox.height / 2 - (editBox.y + editBox.height / 2))).toBeLessThan(2);
  await expect(entry).toContainText("1");
  // What is done to the document, then what is shown beside it: Edit, Share, Comments, Details —
  // the two that open something on the right are together, at the right.
  const left = async (control: ReturnType<typeof page.getByRole>) => (await control.boundingBox())!.x;
  const order = [await left(page.getByRole("button", { name: "Share link…" })), await left(entry), await left(page.getByRole("button", { name: "Details", exact: true }))];
  expect(order).toEqual([...order].sort((a, b) => a - b));
  // and is still there at the end of a long document, where no mark is in sight.
  await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollTo(0, pane.scrollHeight));
  await expect(marker).not.toBeInViewport();
  await expect(entry).toBeInViewport();
  await entry.click();
  await expect(rail).toBeVisible();
  // The mark on the passage is another.
  await page.getByRole("button", { name: "Close comments" }).click();
  await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollTo(0, 0));
  await marker.click();
  await expect(rail).toBeVisible();
});

test("a pane wide enough for outline, article and discussions keeps all three side by side, the outline on the left", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  // The pane is the window less the workspace sidebar: 2000px leaves it past 88rem (1408px).
  await page.setViewportSize({ width: 2000, height: 900 });
  await page.goto(doc.href);
  const pane = page.getByRole("region", { name: "Document content" });
  expect(await pane.evaluate((element) => element.clientWidth)).toBeGreaterThanOrEqual(1408);
  const rail = page.getByRole("complementary", { name: "Document comments" });
  const outlineRail = page.getByRole("complementary", { name: "On this page" });
  const article = page.locator("[data-review-document]");
  await expect(rail).toBeVisible();
  await expect(outlineRail).toHaveCount(1);
  await expect(outlineRail).toBeVisible();
  await expect(page.locator(".kh-outline-inline")).toBeHidden();
  // Outline, article, discussions — the discussions level with their passages, beside the article —
  // none over another, once the column's 120ms slide has settled.
  const order = async () => {
    // Mid-slide a box can be momentarily absent: that is "not yet", for the poll to ask again, not a failure.
    const [outlineBox, articleBox, railBox] = [await outlineRail.boundingBox(), await article.boundingBox(), await rail.boundingBox()];
    if (!outlineBox || !articleBox || !railBox) return false;
    return outlineBox.x >= 0 && outlineBox.x + outlineBox.width <= articleBox.x + 1 && railBox.x >= articleBox.x + articleBox.width - 1;
  };
  await expect.poll(order).toBe(true);
  expect((await rail.boundingBox())!.width).toBe(320);
  expect(await pane.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  // An outline entry still jumps to its heading with the discussions open.
  await outlineRail.getByRole("link", { name: "Beta" }).click();
  await expect(page.getByRole("heading", { name: "Beta" })).toBeInViewport();
  await expect(rail).toBeVisible();

  // Past 1500px of pane the rail fits right of the column where it stands: closing moves nothing.
  const articleX = async () => Math.round((await article.boundingBox())!.x);
  const open = await articleX();
  await page.getByRole("button", { name: "Close comments" }).click();
  await expect(rail).toBeHidden();
  await expect(outlineRail).toBeVisible();
  await page.waitForTimeout(250);
  expect(await articleX()).toBe(open);
  const outlineBox = (await outlineRail.boundingBox())!;
  expect(outlineBox.x + outlineBox.width).toBeLessThanOrEqual(open + 1);
});

test("below 88rem of pane the outline stays on the right, as before", async ({ page, request }) => {
  const doc = await createReviewDocument(request, "## Alpha\n\nA paragraph.\n\n## Beta\n\nAnother.\n");
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  const outlineRail = page.getByRole("complementary", { name: "On this page" });
  await expect(outlineRail).toHaveCount(1);
  await expect(outlineRail).toBeVisible();
  const [outlineBox, articleBox] = [(await outlineRail.boundingBox())!, (await page.locator("[data-review-document]").boundingBox())!];
  expect(outlineBox.x).toBeGreaterThanOrEqual(articleBox.x + articleBox.width - 1);
});

test("the discussions arriving do not move the article", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  // A pane below the rail's 48rem threshold even with the explorer in a drawer: the discussions do not open on arrival.
  await page.setViewportSize({ width: 720, height: 800 });
  // Held back, so the article can be measured before the discussions are known.
  let release = () => {};
  await page.route(`**/api/documents/${doc.documentId}/review-threads`, async (route) => { await new Promise<void>((resolve) => { release = resolve; }); await route.continue(); });
  await page.goto(doc.href);
  const top = async () => Math.round((await page.locator("[data-review-document]").boundingBox())!.y);
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeVisible();
  await expect(page.locator("[data-review-document] p").first()).toBeVisible();
  const before = await top();
  release();
  await expect(page.getByRole("button", { name: "Show comments, 1 comments" })).toBeVisible();
  expect(await top()).toBe(before);
});

test("once the owner has closed the discussions they stay closed, until someone says something new", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  const rail = page.getByRole("complementary", { name: "Document comments" });
  await expect(rail).toBeVisible();
  await page.getByRole("button", { name: "Close comments" }).click();
  await expect(rail).toBeHidden();

  await page.reload();
  await expect(page.getByRole("button", { name: "Show comments, 1 comments" })).toBeVisible();
  await expect(rail).toBeHidden();

  const viewer = phase3Origin("viewer");
  const block = projectReviewBlocks(doc.markdown).find((candidate) => candidate.text.startsWith("Paragraph 3:"))!;
  const created = await request.post(`${viewer}/api/share-review/threads`, { headers: { Origin: viewer }, data: {
    token: doc.links[0].path.split("/").pop(), expectedRevisionId: doc.revisionId, idempotencyKey: crypto.randomUUID(), body: "Something new",
    anchor: { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 0, endUtf16: 11, exact: block.text.slice(0, 11), prefix: "", suffix: block.text.slice(11, 75) },
  } });
  expect(created.status()).toBe(201);
  await page.reload();
  await expect(rail).toBeVisible();
  await expect(rail).toContainText("Something new");
});

test("the owner is shown what is still open; what is resolved is one choice away", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  const [owner, viewer] = [phase3Origin("reviewOwner"), phase3Origin("viewer")];
  const { threads } = await (await request.get(`${owner}/api/documents/${doc.documentId}/review-threads`)).json();
  expect((await request.post(`${owner}/api/documents/${doc.documentId}/review-threads/${threads[0].id}/resolution`, { headers: { Origin: owner }, data: { status: "RESOLVED" } })).ok()).toBe(true);
  const block = projectReviewBlocks(doc.markdown).find((candidate) => candidate.text.startsWith("Paragraph 3:"))!;
  expect((await request.post(`${viewer}/api/share-review/threads`, { headers: { Origin: viewer }, data: {
    token: doc.links[0].path.split("/").pop(), expectedRevisionId: doc.revisionId, idempotencyKey: crypto.randomUUID(), body: "Still to be answered",
    anchor: { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 0, endUtf16: 11, exact: block.text.slice(0, 11), prefix: "", suffix: block.text.slice(11, 75) },
  } })).status()).toBe(201);

  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  const rail = page.getByRole("complementary", { name: "Document comments" });
  const cards = rail.locator("[data-review-thread]").filter({ visible: true });
  await expect(rail).toBeVisible();
  // Resolving a thread via the API does not read its notification. Opening
  // the rail leaves both notifications unread while only one thread is open.
  const entry = page.getByRole("button", { name: "Hide comments, 2 comments, 1 open, 2 unread", exact: true });
  await expect(entry).toBeVisible();
  await expect(entry.getByText("1", { exact: true })).toBeVisible();
  await expect(entry.getByText("2 new", { exact: true })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Filter comments" })).toHaveText("Open");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Still to be answered");

  await rail.getByRole("button", { name: "Filter comments" }).click();
  await page.getByRole("menuitemradio", { name: "All comments", exact: true }).click();
  await expect(cards).toHaveCount(2);

  // Under Open a resolved passage carries no mark (2026-11-26); under Resolved it does, and the open
  // one's mark, hidden by that filter, still leads to its discussion.
  await rail.getByRole("button", { name: "Filter comments" }).click();
  await page.getByRole("menuitemradio", { name: "Open", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.getByRole("button", { name: "1 comment on passage: Paragraph 8" })).toHaveCount(0);
  await page.getByRole("button", { name: "1 comment on passage: Paragraph 3" }).click();
  await expect(rail.getByRole("button", { name: "Filter comments" })).toHaveText("Open");
  await rail.getByRole("button", { name: "Filter comments" }).click();
  await page.getByRole("menuitemradio", { name: "Resolved", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(rail).toContainText("A reviewer's remark");
  await page.getByRole("button", { name: "1 comment on passage: Paragraph 3" }).click();
  await expect(cards).toHaveCount(2);
});

test("discussions that are all resolved do not open by themselves", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  const owner = phase3Origin("reviewOwner");
  const { threads } = await (await request.get(`${owner}/api/documents/${doc.documentId}/review-threads`)).json();
  expect((await request.post(`${owner}/api/documents/${doc.documentId}/review-threads/${threads[0].id}/resolution`, { headers: { Origin: owner }, data: { status: "RESOLVED" } })).ok()).toBe(true);
  // Resolved from the discussions, it would have been seen there; resolved here, its notice is read the same way.
  expect((await request.post(`${owner}/api/review-notifications/mark-read`, { headers: { Origin: owner }, data: { documentId: doc.documentId } })).ok()).toBe(true);
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  // Nothing awaits the owner, so the control carries no number.
  const entry = page.getByRole("button", { name: "Show comments, 1 comments, 0 open", exact: true });
  await expect(entry).toBeVisible();
  await expect(entry).toHaveText("");
  const rail = page.getByRole("complementary", { name: "Document comments" });
  await expect(rail).toBeHidden();
  await expect(page.getByRole("complementary", { name: "On this page" })).toBeVisible();
  // Asked for, the list is on Open and says everything is resolved, offering the history (2026-11-26 amendment).
  await openReviewDiscussions(page);
  await expect(rail.getByRole("button", { name: "Filter comments" })).toHaveText("Open");
  await expect(rail.locator("[data-review-thread]").filter({ visible: true })).toHaveCount(0);
  await expect(rail).toContainText("Every comment is resolved.");
  await rail.getByRole("button", { name: "Show resolved", exact: true }).click();
  await expect(rail.getByRole("button", { name: "Filter comments" })).toHaveText("Resolved");
  await expect(rail.locator("[data-review-thread]").filter({ visible: true })).toHaveCount(1);
});

test("the owner's page keeps one left edge for its title and its article, with discussions open or not", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  const rail = page.getByRole("complementary", { name: "Document comments" });
  const edges = () => page.evaluate(() => {
    const textLeft = (element: Element) => { const range = document.createRange(); range.selectNodeContents(element); return Math.round(range.getClientRects()[0].left); };
    return { title: Math.round(document.querySelector<HTMLElement>('[role="region"][aria-label="Document content"] [aria-label="Title"]')!.getBoundingClientRect().left), article: textLeft(document.querySelector("[data-review-document] p")!) };
  });
  await expect(rail).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeVisible();
  const open = await edges();
  expect(open.article).toBe(open.title);
  await page.getByRole("button", { name: "Close comments" }).click();
  await expect(rail).toBeHidden();
  const closed = await edges();
  expect(closed.article).toBe(closed.title);
});

test("where the pane has no room for a rail, the owner's discussions open over the article instead", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  // Under the rail's 48rem pane.
  await page.setViewportSize({ width: 760, height: 800 });
  await page.goto(doc.href);
  // A drawer would cover the article the owner came to read, so here it waits to be asked for.
  await expect(page.locator(".kh-review-document")).toHaveAttribute("data-review-ready", "");
  await expect(page.getByRole("button", { name: "Show comments, 1 comments" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openReviewDiscussions(page);
  const drawer = page.getByRole("dialog", { name: "Comments" });
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("A reviewer's remark");
  await expect(page.getByRole("complementary", { name: "Document comments" })).toBeHidden();
});

test("a document nobody has commented on still offers its discussion panel, and gives marks no margin", async ({ page, request }) => {
  const doc = await createReviewDocument(request, "## Alpha\n\nA paragraph.\n\n## Beta\n\nAnother.\n");
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.goto(doc.href);
  await expect(page.locator(".kh-review-document")).toHaveAttribute("data-review-ready", "");
  const comments = page.getByRole("button", { name: /^Show comments, 0 comments, 0 open/ });
  await expect(comments).toBeVisible();
  await expect(page.locator("[data-review-marker]")).toHaveCount(0);
  // Retried, not read once: the reading copy is replaced as the editor takes over, and a node read mid-swap has no style.
  await expect(page.locator("[data-review-document]")).toHaveCSS("padding-right", "0px");
});

test("opening and closing the owner's discussions moves nothing under the pointer where the pane has room", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  const article = page.locator("[data-review-document]");
  const crumb = page.getByRole("region", { name: "Document content", exact: true }).getByRole("navigation", { name: "Breadcrumb" });
  const edit = page.getByRole("button", { name: "Details", exact: true });
  const where = async () => ({ crumb: Math.round((await crumb.boundingBox())!.x), article: Math.round((await article.boundingBox())!.x), edit: Math.round((await edit.boundingBox())!.x) });
  // At 2400px, the pane holds the article, rail and outline with the column where it stood.
  // At 1280px, the pane is narrower than the reading column beside the outline, so the rail takes the outline's slot.
  // From 88rem the outline is on the left and the column slides only between 1408px and 1500px of pane
  // (owner-comments-rail spec, 2026-10-21 amendment); the side-by-side test covers that.
  for (const width of [2400, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(doc.href);
    await expect(page.getByRole("textbox", { name: "Content", exact: true })).toBeVisible();
    const rail = page.getByRole("complementary", { name: "Document comments" });
    await expect(rail).toBeVisible();
    await page.getByRole("button", { name: "Close comments" }).click();
    await expect(rail).toBeHidden();
    // Settled: the same place twice, a slide's length apart. A slide can still be under way here (the rail
    // opened by itself on arrival), and one reading taken mid-slide is not where the column rests.
    const settled = async () => { const first = await where(); await page.waitForTimeout(250); return JSON.stringify(first) === JSON.stringify(await where()) ? first : null; };
    let closed: Awaited<ReturnType<typeof where>> | null = null;
    await expect.poll(async () => (closed = await settled()) !== null).toBe(true);
    await page.getByRole("button", { name: /^Show comments/ }).click();
    await expect(rail).toBeVisible();
    // The column slides when it must; let a slide finish before measuring where it ended.
    await expect.poll(where).toEqual(closed);
    expect(await page.getByRole("region", { name: "Document content" }).evaluate((pane) => pane.scrollWidth <= pane.clientWidth)).toBe(true);
  }
});

// Page-chrome spec (2026-11-20), amended 2026-12-10: Full width waits while the discussions rail is open, and when the
// rail is closed it widens the text and, in a pane under 60rem, the outline disclosure with it, marker margin and all.
const fullWidthStored = () => localStorage.getItem("kh.document-full-width") === null && localStorage.setItem("kh.document-full-width", "true");
/** The column's margin slides for 120ms when Full width or the rail changes it; a measure taken mid-slide proves nothing.
 *  Only the pane's finite animations are waited for: a spinner or skeleton never finishes, and a cancelled one rejects. */
const settled = (page: Page) => page.evaluate(() => Promise.all(
  document.querySelector(".kh-document-pane")!.getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished.catch(() => undefined)),
));
const paragraphWidth = (page: Page) => page.locator("[data-review-document] p").first().evaluate((element) => element.getBoundingClientRect().width);

test("Full width waits for the discussions rail, and widens the text once it is closed", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.addInitScript(fullWidthStored);
  await page.setViewportSize({ width: 1488, height: 900 });
  await page.goto(doc.href);
  const rail = page.getByRole("complementary", { name: "Document comments" });
  await expect(rail).toBeVisible();
  // The page has hydrated (it holds the stored choice) and the rail is open: the measure stands.
  await expect(page.locator(".kh-document-pane[data-full-width]")).toBeAttached({ timeout: 15_000 });
  await settled(page);
  expect(await paragraphWidth(page)).toBeLessThanOrEqual(640);
  await page.getByRole("button", { name: "Close comments" }).click();
  await expect(rail).toBeHidden();
  await expect.poll(() => paragraphWidth(page)).toBeGreaterThan(640);
});

test("with Full width on and a marker on the page, the outline disclosure still ends where the text does", async ({ page, request }) => {
  const doc = await documentWithDiscussion(request);
  await page.addInitScript(fullWidthStored);
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto(doc.href);
  await expect(page.locator(".kh-document-pane[data-full-width]")).toBeAttached({ timeout: 15_000 });
  await expect(page.locator("[data-review-marker]").first()).toBeAttached({ timeout: 15_000 });
  const rail = page.getByRole("complementary", { name: "Document comments" });
  await expect(rail).toBeVisible();
  await page.getByRole("button", { name: "Close comments" }).click();
  await expect(rail).toBeHidden();
  await expect.poll(() => paragraphWidth(page)).toBeGreaterThan(640);
  const disclosure = page.locator(".kh-outline-inline.kh-reading-column > details");
  await expect(disclosure).toBeVisible();
  const [box, text] = [(await disclosure.boundingBox())!, await page.locator("[data-review-document] p").first().boundingBox()];
  expect(Math.abs(box.x + box.width - (text!.x + text!.width))).toBeLessThan(2);
});
