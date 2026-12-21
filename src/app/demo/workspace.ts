export const STORAGE_KEY = "kh:guest-demo:v1";
export const LIFETIME = 24 * 60 * 60 * 1000;
export const MAX_DOCUMENTS = 30;
export const MAX_BYTES = 32 * 1024;
export const MAX_TITLE = 100;
export const folders = ["My notes", "Handbook", "Projects"] as const;

export type Note = {
  title: string;
  folder: typeof folders[number];
  body: string;
};

// IDs are offsets. Documents can be edited or appended, never reordered or removed.
export type Workspace = { expiresAt: number; notes: Note[] };

export function newWorkspace(now: number): Workspace {
  return {
    expiresAt: now + LIFETIME,
    notes: [
      {
        title: "Welcome to Knowledge Hub",
        folder: "My notes",
        body: `This is your private copy of a small team's workspace. Follow a link, change a page, or write a note of your own.

## Start exploring

- Read the [[Team handbook]] to see how the team works.
- Open the [[Launch plan]] and follow its links to the project notes.
- Open the [knowledge graph](#graph) to see how the documents connect.

## Try writing a note

Choose **New document** in the sidebar or mobile menu. Give it a title. Type \`[[Launch plan]]\` in the body, then save. The new connection appears in the graph and in the launch plan's backlinks.

Changes stay in this tab for up to 24 hours. Exiting the demo clears your work. Sign in separately to start a permanent workspace.`,
      },
      {
        title: "Team handbook",
        folder: "Handbook",
        body: `We build a field guide for people exploring the coast. Our next release adds walking routes and offline maps.

## Working together

- Write decisions down in [[Meeting notes]] so teammates in other time zones can catch up.
- Include a link to the relevant project, such as the [[Launch plan]].
- New to the team? Start with [[Your first week]].`,
      },
      {
        title: "Your first week",
        folder: "Handbook",
        body: `Welcome aboard! Pick a short route near home and walk it with the guide.

## Field checklist

1. Download a route before you leave.
2. Turn on airplane mode and check the map at each junction.
3. Add anything surprising to [[Field research]].

Bring one suggestion to the next review. The [[Team handbook]] explains how we record decisions.`,
      },
      {
        title: "Launch plan",
        folder: "Projects",
        body: `Our goal is to help walkers find their way even when the signal drops. See [[Field research]] for what happened on the trail.

## Release checklist

- [x] Verify the lighthouse route
- [x] Add offline maps
- [ ] Test the new trail markers in bright sunlight
- [ ] Publish the field guide

## Decisions

We are starting with three coastal walks. The reasoning is in [[Meeting notes]].`,
      },
      {
        title: "Field research",
        folder: "Projects",
        body: `Five walkers tried the lighthouse route on Saturday. Four lost mobile reception near the headland.

> I could see the trail, but I couldn't tell which fork went down to the beach.

## Next test

Show distance to the next junction on the offline map. Track the change in the [[Launch plan]].`,
      },
      {
        title: "Meeting notes",
        folder: "Projects",
        body: `## Route review

The group chose **three short walks** for the first edition. That gives us time to check every junction before publishing.

| Action | Owner |
| --- | --- |
| Check route descriptions | Jo |
| Test offline maps | Sam |

Update the [[Launch plan]] after the next round of [[Field research]].`,
      },
    ],
  };
}

export function noteError(note: Note): string | null {
  if (!note.title.trim() || note.title.length > MAX_TITLE) return "Enter a title of up to 100 characters.";
  if (new TextEncoder().encode(note.body).length > MAX_BYTES) return "Shorten the document to 32 KB or less.";
  return null;
}

/** Browser storage can be unavailable, stale or malformed. Never extend a session on reload. */
export function restoreWorkspace(raw: string | null, now: number): Workspace | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!Number.isSafeInteger(data.expiresAt) || data.expiresAt <= now || data.expiresAt > now + LIFETIME) return null;
    if (!Array.isArray(data.notes) || !data.notes.length || data.notes.length > MAX_DOCUMENTS) return null;
    if (!data.notes.every((note: Note) => note && typeof note.title === "string" && typeof note.body === "string"
      && folders.includes(note.folder) && !noteError(note))) return null;
    return data;
  } catch {
    return null;
  }
}
