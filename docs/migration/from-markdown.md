# Bring a Markdown folder

[繁體中文](from-markdown.zh-TW.md) · [Compare workflows](../comparison.md)

1. Back up the folder. Try a small **copy** with two linked `.md` files and a subfolder. Remove secrets and private material before uploading. To move editing into the browser instead, upload an individual note or create a document and paste its Markdown.
2. Keep relative paths intact. For example, `index.md` can link to `[Setup](guide/setup.md)`. Keep attachments separately. Linkwell stores references without the local image or attachment bytes.
3. Choose **Import folder**, select the copy and inspect **Preview**. Check exclusions, file counts, warnings and the documents proposed for archive. Resolve blocking errors before **Apply**. See the in-app **Help & guides → Folder format** and [configured limits](../configuration.md).
4. Open both documents, follow the link and search for a distinctive phrase. Synced notes are read-only in Linkwell. Edit one original file, select the same root for the existing source, preview the changes and apply again. There is no background watcher.
5. For files you expect to move and edit together, add a stable, unique text value such as `knowledge_id: setup-guide` in YAML frontmatter before the first import. Preserve it on later exports. Review unexpected archives before applying, especially when changing the selected root.

A preview captures one snapshot. Generate a fresh preview if the files or source change. A [My Space ZIP](../features.md) can help verify saved content, but excludes drafts, revision history and attachment bytes.
