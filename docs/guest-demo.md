# Try the guest wiki

**English** · [繁體中文](guest-demo.zh-TW.md)

[Open the demo](https://knowledge-hub-pied.vercel.app/demo) while signed out. You can also choose **Explore demo** on the Google sign-in page. The demo opens a copy of a fictional walking guide team’s wiki without creating an account.

![Coastline wiki with three walking routes, a document tree, a graph and backlinks](images/2027-01-02-guest-demo/after-wiki-desktop.png)

[Watch a page take shape in the guest wiki](images/2027-01-02-guest-demo/guest-wiki.mp4) · Silent walkthrough · 18 seconds

## Follow the field notes

1. Open **Lighthouse loop** in the route table. Follow **Field research** to find out why the team needed offline maps.
2. Under **Backlinks**, choose **Lighthouse loop** to return. On a phone, scroll to the end of the page for backlinks.
3. Search for `breakwater` to locate the missing sign. On a phone, open the menu at the top left to search or browse folders.
4. Open **Knowledge graph** and select **Launch plan** to see the release checklist.

## Edit a page

Choose **Edit** on **Launch plan** and check a task. **Markdown** shows the source. Switch back to **Blocks** to keep editing, then choose **Save**.

![Launch plan open in the block editor](images/2027-01-02-guest-demo/after-editor-desktop.png)

To add a linked page of your own, choose **New document** and give it a title. In the body, type `/h2` on an empty line, choose **Heading 2**, and type a heading. Press Enter and type `[[Launch`. Pick **Launch plan** from the suggestions and save. Follow the link in the saved page. Your new document now appears under **Backlinks** and in the graph.

On a phone, tap the text to show the [formatting bar](images/2027-01-02-guest-demo/after-editor-phone.png). Its slash button opens the [block menu](images/2027-01-02-guest-demo/after-blocks-desktop.png). On a keyboard, use Ctrl+/ or ⌘/ to switch modes and Ctrl+Enter or ⌘+Enter to save. If the block editor can’t load, you can continue in Markdown.

## What stays in this tab

- Saved changes live in this tab’s `sessionStorage` for up to 24 hours from the first visit. Reloading keeps that deadline. **Exit demo** clears the copy after confirmation. A suspended tab checks the deadline when it wakes.
- Save before reloading. If browser storage fails, the warning means only the last successful save can survive a reload. The demo holds up to 30 documents, including the samples, with 32 KiB of UTF-8 Markdown per document.
- Use sample text. File uploads, image loading, navigation to pasted URLs, sharing and private workspace access are unavailable. Wiki suggestions come from your copy.
- **Sign in** opens a separate tab for a permanent workspace. Demo edits stay in the guest tab. Copy any Markdown you want to keep before the demo expires.

The guest route is available on deployments using the [Google identity provider](operations/vercel-layerbase.md#google-demo-login). Signed-in visitors return to their workspace.
