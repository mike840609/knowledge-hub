# Images in editable notes

The new-note composer and inline editor accept a file, a pasted screenshot or a drop in both editing modes. A successful upload inserts an ordinary Markdown image at a stable same-origin path, `/api/assets/<uuid>`. Writes to the note still use the existing draft, revision and autosave flows. No draft or revision contains the bytes or a share token.

**Amended 2027-01-01.** The browser shrinks a larger picture and converts a HEIC photo before the request below, and each picture of a selection is inserted by itself. See [image upload](2027-01-01-image-upload-design.md).

## Storage and access

- The browser sends one PNG, JPEG or WebP per request to `POST /api/workspaces/:workspaceId/images`. The body is the file, up to 4 MiB. Existing notes pass `documentId`. A new note in a folder passes `parentId` to select the folder's source. Otherwise use the same default Notes source as document creation, even after a rename.
- Check write permission before decoding. Validate the bytes, bound decoded pixels, orient, resize and encode a static WebP without metadata on the server. Recheck the active Hub source, folder ancestry or document state (including the page lock) and write permission under the normal mutation locks before committing. Identical normalized content can reuse one upload for the same source and user.
- `knowledge_assets` holds metadata. `AssetStorage` reads and writes bytes on the current transaction. Its first adapter uses a separate MariaDB MEDIUMBLOB table. The source of an asset determines its workspace. Folder sync continues to track external attachments by reference.
- Record managed Markdown image references on each saved revision. Only an uploader or a member who can already read a saved reference can attach an image in that source. Examples in code and plain links grant nothing. Pruning a working revision removes its edges. Retained history and duplicates keep theirs.
- A private read requires current workspace access and either ownership of the upload or a saved reference. An unsaved upload stays private. Keep bytes when text changes or a draft is discarded, since another draft can still refer to them. Amended by [image storage](2027-01-01-image-storage-design.md) §3: the owner of a My Space can delete their own uploads that nothing refers to and that were not used for 30 days, after a preview and a confirmation. Nothing else deletes bytes.
- **Save a copy** recovers a draft into Notes. When the original is in a different Hub source, copy the author's own uploads within that workspace and remap image destinations in the same transaction. Reuse an existing matching upload in Notes. An ordinary save still refuses displaced uploads.
- Public shares load images under `/s/:token/assets/:id`. Named shares use `/api/shares/:token/assets/:id` with the trusted reader identity. Folder and Source shares require a single `d` selecting the exact document. Document shares omit `d`. Check the live grant, audience, scope and current revision's image reference in the same database snapshot as the image read. No image request adds a share view or produces a cacheable response. Keep the existing remote-image policy.

The first release does not package binaries in Markdown downloads or ZIP exports, upload folder-import attachments or require an object storage account.

Amended by [image storage](2027-01-01-image-storage-design.md): ZIP downloads hold the images (§5), smaller copies of each upload are kept and served by the same routes (§1), and a person can insert their earlier uploads again (§2). Plain Markdown downloads still hold no images.
