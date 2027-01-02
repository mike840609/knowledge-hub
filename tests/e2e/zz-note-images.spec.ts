import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, test, type Locator, type Page } from "./fixtures/test";
import { mySpacePaths, personalWorkspaceId } from "./fixtures/my-space";
import { imageMenu } from "./fixtures/image-actions";
import { phase3UnconfiguredOrigin } from "./fixtures/phase3-identities";

const ROUND_TRIP = { timeout: 15_000 };
// Instant creation has its own temporary Content field. Wait for the editor that owns the note.
const editable = (page: Page) => page.locator('main .ProseMirror[aria-label="Content"]');
const markdownToggle = (page: Page) => page.getByRole("button", { name: /^Markdown( source)?$/ });
const uploads = (element: Locator) => element.locator('img[src^="/api/assets/"]');
const png = () => sharp({ create: { width: 80, height: 40, channels: 3, background: "#127753" } }).png().toBuffer();

const actions = (page: Page) => page.locator("main").getByRole("button", { name: "Document actions", exact: true });
const insertImage = (page: Page) => page.getByRole("menuitem", { name: "Insert image", exact: true });

async function chooser(page: Page) {
  await actions(page).click();
  await expect(insertImage(page)).toBeEnabled();
  const picker = page.waitForEvent("filechooser");
  await insertImage(page).click();
  return picker;
}

async function pick(page: Page, buffer: Buffer, name = "Architecture.png") {
  await (await chooser(page)).setFiles({ name, mimeType: "image/png", buffer });
}

test("uploads in a new note, keeps a wikilink and the image through draft and save, and revokes shared access", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const personal = `/api/workspaces/${workspace}/personal`;
  const { value, version } = await (await page.request.get(personal + "?key=draft:new")).json();
  if (value) expect((await page.request.put(personal, { data: { key: "draft:new", value: null, version } })).ok()).toBeTruthy();
  const title = `Illustrated ${Date.now()}`;
  const destination = `Link ${Date.now()}`;
  const response = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: destination, markdown: "Destination" } });
  expect(response.ok()).toBeTruthy();
  const target = await response.json();
  const folder = await page.request.post(`/api/workspaces/${workspace}/folders`, { data: { name: `Sketches ${Date.now()}` } });
  expect(folder.ok()).toBeTruthy();
  const { treeNodeId } = await folder.json();
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&folder=${treeNodeId}`);
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await surface.click();
  await page.keyboard.type(`See [[${destination}]].`);
  await expect(surface.locator("span.kh-wikilink")).toHaveText(destination);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Insert image" })).toHaveCount(0);
  const uploading = page.waitForRequest(request => new URL(request.url()).pathname === `/api/workspaces/${workspace}/images`);
  await pick(page, await png());
  expect(new URL((await uploading).url()).searchParams.get("parentId")).toBe(treeNodeId);
  const thumbnail = uploads(surface);
  await expect(thumbnail).toHaveJSProperty("naturalWidth", 80);
  // Editor cursor markers are zero-width images. A photo border or margin there adds visible gaps.
  const cursor = surface.locator("img.ProseMirror-separator").first();
  await expect(cursor).toHaveCSS("border-top-width", "0px");
  await expect(cursor).toHaveCSS("margin-top", "0px");
  const path = await thumbnail.getAttribute("src");
  expect(path).toMatch(/^\/api\/assets\/[a-f0-9-]{36}$/);
  await (await imageMenu(thumbnail)).getByRole("menuitem", { name: "Size and alignment" }).click();
  const layout = page.getByRole("dialog", { name: "Size and alignment" });
  await layout.getByRole("button", { name: "50%" }).click();
  await layout.getByRole("button", { name: "Align center" }).click();
  await layout.getByRole("button", { name: "Apply" }).click();
  await expect.poll(async () => {
    const draft = await page.request.get(`/api/workspaces/${workspace}/personal?key=draft:new`);
    return (await draft.json()).value?.markdown;
  }).toContain(`(${path})<!-- kh-image width=50% align=center -->`);
  await page.reload();
  await expect(uploads(editable(page))).toHaveJSProperty("naturalWidth", 80);
  await expect(uploads(editable(page))).toHaveAttribute("data-kh-layout", "width=50% align=center");
  const created = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/documents"));
  await page.getByRole("button", { name: "Create document", exact: true }).click();
  const saved = await created;
  expect(saved.ok()).toBeTruthy();
  expect(saved.request().postDataJSON()).toMatchObject({ parentId: treeNodeId, markdown: expect.stringContaining(`[[${destination}]]`) });
  const { sourceId, documentId } = await saved.json();
  await expect(page).toHaveURL(mySpacePaths(workspace).document({ sourceId, documentId }), ROUND_TRIP);
  await expect(uploads(editable(page))).toHaveJSProperty("naturalWidth", 80);
  const file = await page.request.get(path!);
  expect(file.headers()["content-type"]).toBe("image/webp");
  expect(file.headers()["cache-control"]).toContain("no-store");
  expect(file.headers()["x-content-type-options"]).toBe("nosniff");
  const share = await page.request.post(`/api/documents/${documentId}/share-links`, { data: {} });
  const { link } = await share.json();
  await page.goto(link.path);
  const sharedImage = page.getByRole("img", { name: "Architecture" });
  await expect(sharedImage).toHaveJSProperty("naturalWidth", 80);
  const sharedPath = await sharedImage.getAttribute("src");
  expect(sharedPath).toBe(link.path + path!.slice(4));
  expect(await (await page.request.get(sharedPath!)).body()).toEqual(await file.body());
  expect((await page.request.post(`/api/share-links/${link.id}/revoke`)).ok()).toBeTruthy();
  expect((await page.request.get(sharedPath!)).status()).toBe(404);
  expect((await page.request.get(path!)).status()).toBe(200);
  await page.goto(mySpacePaths(workspace).document(target));
  await expect(page.locator("[data-backlinks]")).toContainText(title);
});

test("an instantly created note waits for the pending image before duplicating the saved revision", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const title = "Instant image " + Date.now();
  const created = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/documents"));
  await page.goto(`${mySpacePaths(workspace).newDocument}?title=${encodeURIComponent(title)}`);
  const { sourceId, documentId } = await (await created).json();
  await expect(page).toHaveURL(mySpacePaths(workspace).document({ sourceId, documentId }), ROUND_TRIP);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await expect(page.getByRole("button", { name: "Import Markdown file" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Insert image" })).toHaveCount(0);
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === `/api/workspaces/${workspace}/images`, async route => {
    await hold;
    await route.continue();
  });
  try {
    const uploading = page.waitForRequest(request => new URL(request.url()).pathname === `/api/workspaces/${workspace}/images`);
    await pick(page, await png());
    expect(new URL((await uploading).url()).searchParams.get("documentId")).toBe(documentId);
    await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Import Markdown file" })).toBeHidden();
    await expect(markdownToggle(page)).toBeDisabled();
    await page.keyboard.press("ControlOrMeta+/");
    await expect(editable(page)).toBeVisible();
    expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
    await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
    await expect(insertImage(page)).toBeEnabled();
    await page.getByRole("menuitem", { name: "Duplicate document", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saving your latest changes first" })).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(title + " copy", ROUND_TRIP);
  await expect(uploads(editable(page))).toHaveJSProperty("naturalWidth", 80, ROUND_TRIP);
  const original = await page.request.get(`/api/documents/${documentId}/peek?brief`);
  expect((await original.json()).markdown).toContain(`![Architecture](${await uploads(editable(page)).getAttribute("src")})`);
});

test("rejects invalid images, cross-origin writes and oversized uploads without editing the note", async ({ page, baseURL }) => {
  const workspace = await personalWorkspaceId(page);
  const url = `/api/workspaces/${workspace}/images`;
  const send = (data: Buffer, origin = baseURL!) => page.request.post(url, { headers: { "Content-Type": "image/png", origin }, data });
  expect((await send(await png(), "https://elsewhere.invalid")).status()).toBe(403);
  expect((await send(Buffer.from("<svg/>"))).status()).toBe(415);
  expect((await send(Buffer.alloc(4 * 1024 * 1024 + 1))).status()).toBe(413);
  expect((await page.request.get("/api/assets/not-an-asset")).status()).toBe(404);
  const response = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: "Upload validation", markdown: "Do not lose this." } });
  const { sourceId, documentId } = await response.json();
  await page.goto(mySpacePaths(workspace).document({ sourceId, documentId }));
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await pick(page, Buffer.alloc(4 * 1024 * 1024 + 1));
  await expect(page.getByRole("alert").filter({ hasText: "4 MiB" })).toBeVisible();
  await pick(page, Buffer.from("not a png"));
  await expect(page.getByRole("alert").filter({ hasText: "PNG" })).toBeVisible();
  await expect(editable(page)).toHaveText("Do not lose this.");
  await expect(uploads(editable(page))).toHaveCount(0);
});

async function transfer(target: Locator, action: "paste" | "dragenter" | "dragover" | "drop", name: string, point?: { x: number; y: number }) {
  await target.evaluate((element, { bytes, action, name, point }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type: "image/png" }));
    const rect = (element.querySelector("p") ?? element).getBoundingClientRect();
    const source = element instanceof HTMLTextAreaElement;
    const event = action === "paste"
      ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
      : new DragEvent(action, { dataTransfer: data, clientX: point?.x ?? rect.x + (source ? 20 : 5), clientY: point?.y ?? rect.y + (source ? 24 : 10), bubbles: true, cancelable: true });
    element.dispatchEvent(event);
  }, { bytes: [...await png()], action, name, point });
}

test("refused drops have no preview but still reach the editor for an explanation", async ({ page }, testInfo) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Refused%20drop`);
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  const line = page.locator(".kh-image-drop-line");
  const requests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.endsWith("/images")) requests.push(request.url());
  });
  // Chromium ignores dropEffect assignments on synthetic transfers. Check the
  // native operation before dispatching drop, which "none" would suppress.
  async function drop(file: string, point: { x: number; y: number }) {
    const session = await page.context().newCDPSession(page);
    const operation = await page.evaluateHandle(() => {
      const result = { effect: "" };
      window.addEventListener("dragover", event => { result.effect = event.dataTransfer!.dropEffect; }, { once: true });
      return result;
    });
    const data = { items: [], files: [file], dragOperationsMask: 1 };
    try {
      await session.send("Input.dispatchDragEvent", { type: "dragEnter", data, ...point });
      await session.send("Input.dispatchDragEvent", { type: "dragOver", data, ...point });
      expect(await operation.jsonValue()).toEqual({ effect: "copy" });
      await expect(line).toHaveCount(0);
      await session.send("Input.dispatchDragEvent", { type: "drop", data, ...point });
    } finally {
      await operation.dispose();
      await session.detach();
    }
  }
  const unsupported = testInfo.outputPath("Unsupported.gif");
  const supported = testInfo.outputPath("Picture.png");
  await writeFile(supported, await png());
  await writeFile(unsupported, await sharp(supported).gif().toBuffer());
  const paragraph = (await surface.locator("p").first().boundingBox())!;
  await drop(unsupported, { x: paragraph.x + 30, y: paragraph.y + 10 });
  await expect(page.getByRole("alert").filter({ hasText: "PNG" })).toBeVisible();
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.fill("~~~\nexample\n~~~");
  const box = (await field.boundingBox())!;
  await drop(supported, { x: box.x + 42, y: box.y + 48 });
  await expect(page.getByRole("alert").filter({ hasText: "Drop inside the text" })).toBeVisible();
  await expect(field).toHaveValue("~~~\nexample\n~~~");
  expect(requests).toEqual([]);
});

test("image drag shows the paragraph edge or exact text gap without moving the caret or uploading early", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const response = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: "Drop preview", markdown: "First\n\nLeft Right\n\nLast\n\n~~~\nexample\n~~~" } });
  const doc = await response.json();
  await page.goto(mySpacePaths(workspace).document(doc));
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.locator("p").filter({ hasText: "Last" }).click();
  await page.keyboard.press("End");
  const caretPosition = () => page.evaluate(() => {
    const selection = window.getSelection();
    return [selection?.anchorNode?.textContent, selection?.anchorOffset, selection?.isCollapsed];
  });
  await expect.poll(caretPosition).toEqual(["Last", 4, true]);
  const uploadsStarted: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.endsWith("/images")) uploadsStarted.push(request.url());
  });
  const paragraph = surface.locator("p").filter({ hasText: "Left Right" });
  const { edge, gap, width } = await paragraph.evaluate(p => {
    const rect = p.getBoundingClientRect();
    const range = document.createRange();
    range.setStart(p.firstChild!, 5);
    range.collapse(true);
    const at = range.getBoundingClientRect();
    return { edge: { x: rect.left + 1, y: rect.top + 1 }, gap: { x: at.left, y: at.top + at.height / 2 }, width: rect.width };
  });
  const line = page.locator(".kh-image-drop-line");
  await transfer(paragraph, "dragover", "Here.png", edge);
  await expect(line).toBeVisible();
  await expect(line).toHaveCSS("pointer-events", "none");
  const boundary = (await line.boundingBox())!;
  expect(boundary.width).toBeGreaterThan(width * 0.9);
  expect(Math.abs(boundary.y - edge.y)).toBeLessThan(4);
  await transfer(paragraph, "dragover", "Here.png", gap);
  await expect.poll(async () => (await line.boundingBox())?.width).toBe(2);
  const caret = (await line.boundingBox())!;
  expect(Math.abs(caret.x - gap.x)).toBeLessThan(3);
  expect(caret.y).toBeLessThan(gap.y);
  expect(caret.y + caret.height).toBeGreaterThan(gap.y);
  expect(await caretPosition()).toEqual(["Last", 4, true]);
  // Crossing into a new element can deliver dragenter and dragleave without another dragover.
  const code = surface.locator("pre code");
  const box = (await code.boundingBox())!;
  await transfer(code, "dragenter", "Here.png", { x: box.x + 10, y: box.y + box.height / 2 });
  await expect(line).toBeHidden({ timeout: 750 });
  await transfer(paragraph, "dragenter", "Here.png", gap);
  await expect(line).toBeVisible();
  await paragraph.dispatchEvent("dragleave");
  await expect(line).toBeHidden({ timeout: 750 });
  await transfer(paragraph, "dragover", "Here.png", gap);
  await expect(line).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(line).toBeHidden({ timeout: 750 });
  await transfer(paragraph, "dragover", "Here.png", gap);
  await expect(line).toBeVisible();
  expect(uploadsStarted).toEqual([]);
  await transfer(paragraph, "drop", "Here.png", gap);
  await expect(line).toBeHidden({ timeout: 750 });
  await expect(uploads(surface)).toHaveCount(1);
  expect(uploadsStarted).toHaveLength(1);
  await markdownToggle(page).click();
  await expect(page.getByRole("textbox", { name: "Markdown" })).toHaveValue(/Left !\[Here\]\([^)]+\)Right/);
});

test("a stationary file keeps its preview until the browser silently cancels the drag", async ({ page }) => {
  await page.clock.install();
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Cancelled%20drag`);
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  const line = page.locator(".kh-image-drop-line");
  // A held file produces repeated dragover events, even at identical coordinates.
  for (let i = 0; i < 4; i++) {
    await transfer(surface, "dragover", "Held.png");
    await page.clock.fastForward(600);
    await expect(line).toHaveCount(1);
  }
  // OS file drags have no source element in this tab to receive dragend.
  await page.clock.fastForward(2500);
  await expect(line).toHaveCount(0, { timeout: 750 });
  await expect(uploads(surface)).toHaveCount(0);
});

test("a sidebar link waits for a pasted screenshot, and Back reports an interrupted upload", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const paths = mySpacePaths(workspace);
  const create = async (markdown: string) => {
    const result = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: markdown + Date.now(), markdown } });
    expect(result.ok()).toBeTruthy();
    return paths.document(await result.json());
  };
  const here = await create("First note");
  const there = await create("Second note");
  await page.goto(here);
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  const other = page.locator(`a[data-note-prefetch][href="${there}"]`).first();
  await expect(other).toBeVisible(ROUND_TRIP);
  const holdPaste = async (check: () => Promise<void>) => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(url => url.pathname === `/api/workspaces/${workspace}/images`, async route => {
      await held;
      await route.continue();
    }, { times: 1 });
    try {
      await surface.click();
      await surface.press("ControlOrMeta+End");
      await transfer(surface, "paste", "Screenshot.png");
      await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
      await check();
    } finally {
      release();
    }
  };
  await holdPaste(async () => {
    await other.click();
    await expect(page.getByRole("status").filter({ hasText: "Wait for the image upload to finish" })).toBeVisible();
    await expect(page).toHaveURL(here);
    await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
  });
  await expect(uploads(surface)).toHaveJSProperty("naturalWidth", 80, ROUND_TRIP);
  await expect(page.locator("[data-autosave-status]")).toHaveAttribute("data-autosave-status", "saved", ROUND_TRIP);
  await other.click();
  await expect(page).toHaveURL(there, ROUND_TRIP);
  await expect(surface).toContainText("Second note", ROUND_TRIP);
  await holdPaste(async () => {
    await page.goBack();
    await expect(page).toHaveURL(here, ROUND_TRIP);
    await expect(page.getByRole("status").filter({ hasText: "The image upload was interrupted" })).toBeVisible(ROUND_TRIP);
  });
  await expect(surface).toContainText("First note", ROUND_TRIP);
  await expect(uploads(surface)).toHaveCount(1);
});

test("rich text paste and drop keep the text without copying a shared image grant or embedded bytes", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const created = await page.request.post(`/api/workspaces/${workspace}/documents`, {
    data: { title: "Clipboard images", markdown: "Original." },
  });
  const { sourceId, documentId } = await created.json();
  await page.goto(mySpacePaths(workspace).document({ sourceId, documentId }));
  const surface = editable(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.click();
  for (const action of ["paste", "drop"]) {
    await surface.evaluate((element, action) => {
      const data = new DataTransfer();
      const shared = location.origin + "/s/7c2f36f0-70a5-47bb-8772-b751510b7d88/assets/0199f000-0000-7000-8000-000000000011";
      data.setData("text/html", `<p>From ${action}<img src="${shared}"><img src="data:image/png;base64,AAAA"></p>`);
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(action === "paste"
        ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
        : new DragEvent("drop", { dataTransfer: data, clientX: rect.x + 2, clientY: rect.y + 10, bubbles: true, cancelable: true }));
    }, action);
    await expect(surface).toContainText("From " + action);
    await expect(page.getByRole("alert").filter({ hasText: "image file" })).toBeVisible();
    await page.getByRole("alert").filter({ hasText: "image file" }).getByRole("button", { name: "Dismiss" }).click();
  }
  // ProseMirror selects dropped text. Start a separate paste at a caret so
  // the Markdown paste doesn't intentionally replace that selection.
  await surface.press("ControlOrMeta+End");
  await surface.evaluate(element => {
    const data = new DataTransfer();
    data.setData("text/plain", "https://example.test/path![Photo](/s/secret/assets/photo)");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole("alert").filter({ hasText: "image file" })).toBeVisible();
  await expect(surface).not.toContainText("/s/secret/");
  await page.getByRole("alert").filter({ hasText: "image file" }).getByRole("button", { name: "Dismiss" }).click();
  await surface.press("ControlOrMeta+End");
  await surface.evaluate(element => {
    const data = new DataTransfer();
    data.setData("text/plain", "Before![private](/api/shares/token/assets/photo)![bytes](data:image/png;base64,AAAA)After");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(surface).toContainText("BeforeAfter");
  await expect(page.getByRole("alert").filter({ hasText: "image file" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Paste options" })).toHaveCount(0);
  await markdownToggle(page).click();
  const value = await page.getByRole("textbox", { name: "Markdown" }).inputValue();
  expect(value).toContain("From paste");
  expect(value).toContain("From drop");
  expect(value).toContain("BeforeAfter");
  expect(value).not.toMatch(/7c2f36f0|\/s\/secret\/|\/api\/shares\/|data:image|!\[/);
});

for (const mode of ["composer", "inline editor"]) {
  test(`the ${mode} title rejects thumbnail and embedded image transfers and keeps ordinary URLs`, async ({ page, context }) => {
    const workspace = await personalWorkspaceId(page);
    const title = "Keep my title " + Date.now();
    await page.goto(`${mySpacePaths(workspace).newDocument}?${mode === "composer" ? "compose&" : ""}title=${encodeURIComponent(title)}`);
    await expect(editable(page)).toBeEditable(ROUND_TRIP);
    const field = page.getByRole("textbox", { name: "Title", exact: true });
    await expect(field).toHaveValue(title, ROUND_TRIP);
    const uploads: string[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === `/api/workspaces/${workspace}/images`) uploads.push(request.url());
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    async function paste(text: string) {
      await page.evaluate(text => navigator.clipboard.writeText(text), text);
      await field.selectText();
      await field.press("ControlOrMeta+v");
    }
    const path = "/s/token/assets/0199f000-0000-7000-8000-000000000011";
    for (const url of [new URL(path, page.url()).href, path.replace("/s/", "/api/shares/"), "data:image/png;base64,AAAA", "blob:https://example.test/photo"]) {
      await paste(url);
      await expect(field).toHaveValue(title);
      await expect(page.getByRole("status").filter({ hasText: "Skipped a shared or embedded image. Use Insert image" })).toBeVisible();
      const prevented = await field.evaluate((element, url) => {
        const data = new DataTransfer();
        data.setData("text/uri-list", url);
        data.items.add(new File(["thumbnail"], "photo.png", { type: "image/png" }));
        const drop = new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true });
        return !element.dispatchEvent(drop);
      }, url);
      expect(prevented).toBe(true);
    }
    const ordinary = "https://example.test/notes/photo.png";
    await paste(ordinary);
    await expect(field).toHaveValue(ordinary);
    expect(uploads).toEqual([]);
  });
}

test("the native Markdown clipboard and drop cannot insert the grant of a shared thumbnail", async ({ page, context }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Clipboard`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.fill("Keep this");
  await field.selectText();
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  const path = "/s/7c2f36f0-70a5-47bb-8772-b751510b7d88/assets/0199f000-0000-7000-8000-000000000011";
  await page.evaluate(async path => {
    const url = location.origin + path;
    await navigator.clipboard.write([new ClipboardItem({
      "text/plain": new Blob([url], { type: "text/plain" }),
      "text/html": new Blob([`<img src="${url}">`], { type: "text/html" }),
    })]);
  }, path);
  await field.press("Control+v");
  await expect(field).toHaveValue("Keep this");
  await expect(page.getByRole("alert").filter({ hasText: "image file" })).toBeVisible();
  const namedPath = path.replace("/s/", "/api/shares/");
  for (const url of [path, namedPath, "data:image/png;base64,AAAA", "blob:https://example.test/photo"]) {
    const prevented = await field.evaluate((element, url) => {
      const data = new DataTransfer();
      data.setData("text/uri-list", url);
      const event = new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }, url);
    expect(prevented).toBe(true);
  }
  await page.evaluate(path => navigator.clipboard.writeText(`Private ![example](${location.origin}${path})`), namedPath);
  await field.selectText();
  await field.press("Control+v");
  await expect(field).toHaveValue("Keep this");
  await page.evaluate(() => navigator.clipboard.writeText("A normal note about images"));
  await field.selectText();
  await field.press("Control+v");
  await expect(field).toHaveValue("A normal note about images");
});

test("Markdown rejects an image inside code or a link URL before making an upload", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Code%20sample`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  const requests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === `/api/workspaces/${workspace}/images`) requests.push(request.url());
  });
  for (const text of ["~~~\nexample\n~~~", "Use `example` here", "[Read](example.md)"]) {
    await field.fill(text);
    await field.evaluate((node: HTMLTextAreaElement) => {
      const at = node.value.indexOf("example") + 2;
      node.setSelectionRange(at, at);
    });
    await pick(page, await png());
    await expect(page.getByRole("alert").filter({ hasText: "Place the cursor" })).toBeVisible();
    await expect(field).toHaveValue(text);
    await page.getByRole("button", { name: "Remove Architecture.png" }).click();
  }
  expect(requests).toEqual([]);
});

test("Markdown previews blank lines and image edges but never promises to insert in fenced code", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Markdown%20preview`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  const line = page.locator(".kh-image-drop-line");
  await field.fill("First\n\nLast");
  await field.scrollIntoViewIfNeeded();
  const box = (await field.boundingBox())!;
  const middle = { x: box.x + 42, y: box.y + 48 };
  await transfer(field, "dragover", "Gap.png", middle);
  await expect(line).toBeVisible();
  const blank = (await line.boundingBox())!;
  expect(Math.abs(blank.y + blank.height / 2 - middle.y)).toBeLessThan(6);
  await field.fill("~~~\nexample\n~~~");
  await transfer(field, "dragover", "Gap.png", middle);
  await expect(line).toBeHidden({ timeout: 750 });
  const before = "![Old](/old) and more";
  await field.fill(before);
  const inside = { x: box.x + 42, y: box.y + 24 };
  await transfer(field, "dragover", "Edge.png", inside);
  await expect(line).toBeVisible();
  expect(Math.abs((await line.boundingBox())!.x - box.x - 17)).toBeLessThan(3);
  await transfer(field, "drop", "Edge.png", inside);
  await expect(line).toBeHidden();
  await expect(field).toHaveValue(/^!\[Edge\]\(\/api\/assets\/[^)]+\)!\[Old\]\(\/old\) and more$/);
});

test("a long Markdown note keeps list indentation and distant picture references when dragging", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Long%20source`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  const line = page.locator(".kh-image-drop-line");
  const original = "![Old][picture]\n\n" + "- Other task with notes\n".repeat(150) + "\n[picture]: /old";
  await field.fill(original);
  await field.press("Control+Home");
  const box = (await field.boundingBox())!;
  const inside = { x: box.x + 42, y: box.y + 24 };
  // Native dragover repeats while a background analysis finishes.
  await expect.poll(async () => {
    await transfer(field, "dragover", "Before.png", inside);
    const marker = await line.boundingBox({ timeout: 500 }).catch(() => null);
    return marker ? Math.abs(marker.x - box.x - 17) : Infinity;
  }, ROUND_TRIP).toBeLessThan(3);
  await transfer(field, "drop", "Before.png", inside);
  await expect(field).toHaveValue(/^!\[Before\]\(\/api\/assets\/[^)]+\)!\[Old\]\[picture\]/);
  await field.fill("- Item\n\n    ");
  const list = (await field.boundingBox())!;
  const gap = { x: list.x + 80, y: list.y + 72 };
  await transfer(field, "dragover", "List.png", gap);
  await expect(line).toBeVisible();
  await transfer(field, "drop", "List.png", gap);
  await expect(field).toHaveValue(/^- Item\n\n    !\[List\]\(\/api\/assets\/[^)]+\)$/);
});

test("a Markdown drop inserts on the pointed line even with the caret on another line", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Drop%20target`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.fill("First line\n\nOther line");
  await field.press("Control+End");
  await field.scrollIntoViewIfNeeded();
  const line = page.locator(".kh-image-drop-line");
  await transfer(field, "dragover", "Here.png");
  await expect(line).toBeVisible();
  const marker = (await line.boundingBox())!;
  const box = (await field.boundingBox())!;
  expect(marker.y).toBeGreaterThan(box.y);
  expect(marker.y).toBeLessThan(box.y + 24);
  expect(marker.height).toBeGreaterThan(8);
  expect(await field.evaluate((node: HTMLTextAreaElement) => node.selectionStart)).toBe("First line\n\nOther line".length);
  await transfer(field, "drop", "Here.png");
  await expect(line).toBeHidden();
  await expect(field).toHaveValue(/!\[Here\]\(\/api\/assets\//);
  const [first, blank, last] = (await field.inputValue()).split("\n");
  expect(first).toContain("![Here](");
  expect(first.replace(/!\[Here\]\([^)]+\)/, "")).toBe("First line");
  expect([blank, last]).toEqual(["", "Other line"]);
});

test("a pending Markdown image follows edits on both sides but never inserts into replacement text", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Moving%20cursor`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  async function delayedUpload(edit: () => Promise<void>) {
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/images", async route => {
      const response = await route.fetch();
      await hold;
      await route.fulfill({ response });
    }, { times: 1 });
    try {
      await pick(page, await png());
      await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
      await edit();
    } finally {
      release();
    }
    await expect(markdownToggle(page)).toBeEnabled();
  }
  await field.fill("Old paragraph");
  await field.press("Control+End");
  await delayedUpload(async () => {
    await field.press("Control+a");
    await field.pressSequentially("Replacement");
  });
  await expect(field).toHaveValue("Replacement");
  await expect(page.getByRole("alert").filter({ hasText: "insertion point" })).toBeVisible();

  await field.fill("Left Right");
  await field.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(5, 5));
  await delayedUpload(async () => {
    await field.press("Control+Home");
    await field.pressSequentially("Start ");
    await field.press("Control+End");
    await field.pressSequentially(" End");
  });
  await expect(field).toHaveValue(/^Start Left !\[Architecture\]\(\/api\/assets\/[^)]+\)Right End$/);
});

test("an in-flight Markdown upload cannot write into a different revision adopted on refresh", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const base = `/api/workspaces/${workspace}`;
  const title = "Replacement while uploading";
  const created = await page.request.post(base + "/documents", { data: { title, markdown: "Original" } });
  const { sourceId, documentId, revisionId } = await created.json();
  await page.goto(mySpacePaths(workspace).document({ sourceId, documentId }));
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  await markdownToggle(page).click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.press("Control+End");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === base + "/images", async route => {
    const response = await route.fetch();
    await hold;
    await route.fulfill({ response });
  });
  try {
    await pick(page, await png());
    await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
    const changed = await page.request.patch(`/api/documents/${documentId}`, {
      data: { title, markdown: "Remote revision", expectedCurrentRevisionId: revisionId },
    });
    expect(changed.ok()).toBeTruthy();
    // Returning to an idle tab asks the server for the latest revision.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(field).toHaveValue("Remote revision", ROUND_TRIP);
  } finally {
    release();
  }
  await page.unrouteAll({ behavior: "wait" });
  await expect(markdownToggle(page)).toBeEnabled();
  await expect(field).toHaveValue("Remote revision");
  await expect(page.getByRole("alert").filter({ hasText: "document changed" })).toBeVisible();
});

test("pastes and drops into the inline editor and Markdown, then autosaves actual images", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  const response = await page.request.post(`/api/workspaces/${workspace}/documents`, { data: { title: "Image paste and drop", markdown: "Before and after." } });
  const { sourceId, documentId } = await response.json();
  await page.goto(mySpacePaths(workspace).document({ sourceId, documentId }));
  const surface = editable(page);
  const toggle = markdownToggle(page);
  await expect(surface).toBeEditable(ROUND_TRIP);
  await surface.click();
  await page.keyboard.press("Control+End");
  await transfer(surface, "paste", "Screenshot.png");
  await expect(uploads(surface)).toHaveJSProperty("naturalWidth", 80);
  await transfer(surface, "drop", "Dropped.png");
  await expect(uploads(surface)).toHaveCount(2);
  const source = page.getByRole("textbox", { name: "Markdown" });
  await toggle.click();
  await expect(source).toHaveValue(/!\[Screenshot\]\(\/api\/assets\//);
  await expect(source).toHaveValue(/!\[Dropped\]\(\/api\/assets\//);
  await source.press("Control+End");
  await source.press("Enter");
  await transfer(source, "paste", "unsafe](https://elsewhere.invalid).png");
  await expect(source).toHaveValue(/!\[unsafe[^\]]*\]\(\/api\/assets\//);
  expect(await source.inputValue()).not.toContain("](https://elsewhere");
  await transfer(source, "drop", "last.png");
  await expect(source).toHaveValue(/!\[last\]\(\/api\/assets\//);
  const written = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/" + documentId)
    && r.request().postDataJSON().markdown.includes("![last]"));
  await source.press("Control+s");
  expect((await written).ok()).toBeTruthy();
  await page.reload();
  await expect(uploads(editable(page))).toHaveCount(4);
  await expect(editable(page)).toContainText("Before and after.");
  await expect(uploads(editable(page)).last()).toHaveJSProperty("naturalWidth", 80);
});

test("an anonymous folder reader can only fetch the selected document’s current images", async ({ page, browser, baseURL }) => {
  const workspace = await personalWorkspaceId(page);
  const api = `/api/workspaces/${workspace}`;
  const uploaded = await page.request.post(api + "/images", {
    data: await png(), headers: { origin: baseURL!, "content-type": "image/png" },
  });
  expect(uploaded.status()).toBe(201);
  const { id, url } = await uploaded.json();
  const { treeNodeId } = await (await page.request.post(api + "/folders", { data: { name: "Album " + Date.now() } })).json();
  const document = await page.request.post(api + "/documents", {
    data: { title: "Photograph", parentId: treeNodeId, markdown: `![Cover][img]\n\n[img]: ${url}` },
  });
  expect(document.status()).toBe(201);
  const { documentId } = await document.json();
  const { link } = await (await page.request.post(`/api/tree-nodes/${treeNodeId}/share-links`, { data: {} })).json();
  const origin = phase3UnconfiguredOrigin();
  const reader = await browser.newPage({ baseURL: origin });
  try {
    await reader.goto(link.path);
    const image = reader.getByRole("img", { name: "Cover" });
    const path = `${link.path}/assets/${id}`;
    const scoped = `${path}?d=${documentId}`;
    await expect(image).toHaveAttribute("src", scoped);
    await expect(image).toHaveJSProperty("naturalWidth", 80);
    expect((await reader.request.get(url)).status()).toBe(503); // No SSO reader on this server.
    expect((await reader.request.get(path)).status()).toBe(404);
    expect((await reader.request.get(scoped + "&d=" + documentId)).status()).toBe(404);
    expect((await reader.request.get(scoped)).headers()["cache-control"]).toContain("no-store");
    expect((await page.request.post(`/api/share-links/${link.id}/revoke`)).ok()).toBeTruthy();
    expect((await reader.request.get(scoped)).status()).toBe(404);
  } finally {
    await reader.close();
  }
});

test.describe("touch editor", () => {
  test.use({ viewport: { width: 320, height: 720 }, hasTouch: true });
  test("keeps controls in view and inserts a batch in order even while typing", async ({ page }) => {
    const workspace = await personalWorkspaceId(page);
    await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Mobile%20images`);
    const surface = editable(page);
    const create = page.getByRole("button", { name: "Create document", exact: true });
    const pane = page.getByRole("region", { name: "Document content" });
    await expect(surface).toBeEditable(ROUND_TRIP);
    await surface.tap();
    // Touch block actions now live above the keyboard. They must never cover the text or an image.
    await expect(page.locator(".kh-block-gutter")).toBeHidden();
    await expect(page.getByRole("toolbar", { name: "Text formatting" }).getByRole("button", { name: "Block actions" })).toBeVisible();
    await expect(actions(page)).toBeInViewport({ ratio: 1 });
    // Above the keyboard, and nowhere else outside the menu.
    await expect(page.getByRole("button", { name: "Insert image" })).toHaveCount(1);
    await expect(page.getByRole("toolbar", { name: "Text formatting" }).getByRole("button", { name: "Insert image" })).toBeVisible();
    await expect(create).toBeInViewport({ ratio: 1 });
    expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const buffer = await png();
    let resume!: () => void;
    const paused = new Promise<void>(resolve => { resume = resolve; });
    await page.route("**/images", async route => { await paused; await route.continue(); }, { times: 1 });
    await page.keyboard.type("Before");
    await (await chooser(page)).setFiles(["One.png", "Two.png"].map(name => ({ name, mimeType: "image/png", buffer })));
    try {
      await expect(create).toBeDisabled();
      await expect(page.getByRole("button", { name: "Upload .md" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
      await page.keyboard.type("After");
    } finally {
      resume();
    }
    await expect(uploads(surface)).toHaveCount(2);
    await expect(uploads(surface).first()).toHaveAttribute("alt", "One");
    await expect(uploads(surface).last()).toHaveAttribute("alt", "Two");
    const created = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/documents"));
    await create.click();
    expect((await created).postDataJSON().markdown).toMatch(/^Before!\[One\]\([^)]+\)!\[Two\]\([^)]+\)After/);
    await expect(page).not.toHaveURL(/\/new\?/);
    await expect(surface).toBeEditable(ROUND_TRIP);
    await expect(uploads(surface)).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Insert image" })).toHaveCount(0);
    await surface.press("ControlOrMeta+End");
    await page.locator("main").getByRole("button", { name: "Document actions", exact: true }).click();
    const menuInsert = page.getByRole("menuitem", { name: "Insert image", exact: true });
    await expect(menuInsert).toBeInViewport({ ratio: 1 });
    const fromMenu = page.waitForEvent("filechooser");
    await menuInsert.click();
    await (await fromMenu).setFiles({ name: "Three.png", mimeType: "image/png", buffer: await png() });
    await expect(uploads(surface)).toHaveCount(3);
    await expect(uploads(surface).last()).toHaveJSProperty("naturalWidth", 80);
    expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});

test("cancelling a multi-file upload leaves Markdown and new typing intact and permits retry", async ({ page }) => {
  const workspace = await personalWorkspaceId(page);
  await page.goto(`${mySpacePaths(workspace).newDocument}?compose&title=Cancel%20images`);
  await expect(editable(page)).toBeEditable(ROUND_TRIP);
  const toggle = markdownToggle(page);
  await toggle.click();
  const field = page.getByRole("textbox", { name: "Markdown" });
  await field.fill("First");
  await field.press("Control+End");
  let count = 0;
  let finish!: () => void;
  const pause = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/images", async route => {
    if (++count === 2) {
      await pause;
      await route.abort();
    } else await route.continue();
  });
  const buffer = await png();
  await (await chooser(page)).setFiles(["First.png", "Second.png"].map(name => ({ name, mimeType: "image/png", buffer })));
  await expect.poll(() => count).toBe(2);
  await expect(toggle).toBeDisabled();
  await field.pressSequentially(" and last");
  await page.getByRole("button", { name: "Cancel upload" }).click();
  finish();
  await expect(toggle).toBeEnabled();
  await expect(field).toHaveValue(/^First!\[First\]\(\/api\/assets\/[^)]+\) and last$/);
  await field.press("Control+End");
  await pick(page, buffer, "Retry.png");
  await expect(field).toHaveValue(/^First!\[First\]\([^)]+\) and last!\[Retry\]\(\/api\/assets\//);
});
