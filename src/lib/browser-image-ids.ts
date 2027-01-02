const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Every id that stands in what this browser keeps: drafts, recovery copies, comment drafts, note templates. The server
 * cannot know them, so it is told, and keeps the images they name (image storage design §3). Which of the ids belong to
 * images is not for this to judge. It throws when something kept cannot be read: then it is not known what to keep.
 */
export function browserImageIds(): string[] {
  const ids = new Set<string>();
  for (const area of ["localStorage", "sessionStorage"] as const) {
    let storage: Storage;
    // A browser that does not let a page keep anything holds no draft either.
    try { storage = window[area]; } catch { continue; }
    for (let index = 0; index < storage.length; index++) {
      for (const [id] of (storage.getItem(storage.key(index)!) ?? "").matchAll(ID)) ids.add(id.toLowerCase());
    }
  }
  return [...ids];
}
