# Contextual actions for documents, editing and management

## Scope

A right click acts on the object under the pointer. The existing sidebar and Home menus are the reference. Keep a visible, named trigger for touch and keyboard users. Use the same menu items for both openings, honour Shift+F10 and the context menu key, support arrow navigation and Escape, and keep the original click and drag behaviours. Never capture a whole page. Preserve ordinary browser selection, paste, spellcheck, image saving, link opening and modified clicks.

## Targets

- Search results, Insights articles, backlinks, resolved links in the inspector, Graph list rows and resolved graph nodes offer side peek, open in a new tab, copy private link and toggle favorite. Use the row's URL, including its archive scope, and the row's own source and document identity. Archived results keep navigation and copy, with no preview. Unresolved nodes keep their create affordance. Panning, pulling nodes and zooming must still work.
- A block grip opens its existing menu, preserving multi-block actions inside a range. A row or column grip opens the menu for that axis. Do not change a cell or a block on menu open. Keep the existing pointer, mobile and keyboard controls.
- Leave the browser menu on the image itself. A single selected image does not need the floating text formatting bar. Place an accessible actions button beside an editable image for replacement, editing alternative text, and removing just this occurrence from the document. Preserve image metadata, surrounding content, undo, paste/drop insertion, existing upload limits, cancellation and autosave. Stale uploads must never overwrite newer content. Read-only documents keep their reader behaviour.
- Source rows keep new-tab and copy-source-link actions, and offer sync for eligible folders plus rename, archive or restore according to permissions. Reuse the existing workflows and confirmations.
- In My shares, apply share-link operations to the label, status, expiry and views. Keep the original document link native. Reuse active-link copy, details and confirmed revocation, respecting the link state.
- On comment and reply headers, offer the actions of that specific comment's overflow menu under the existing author and moderation rules. Keep body text and reply forms native.

Use the product's existing design language, URL builders, access checks, editor transactions and components. The review covers normal and narrow layouts, keyboard access, target identity, disabled actions, uploads and drag interactions.
