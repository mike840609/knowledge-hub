export const STORAGE_KEY = "kh:guest-demo:v1";
export const LIFETIME = 24 * 60 * 60 * 1000;
export const MAX_DOCUMENTS = 30;
export const MAX_BYTES = 32 * 1024;
export const MAX_TITLE = 100;
export const folders = ["My notes", "Routes", "Projects", "Handbook"] as const;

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
        body: `Explore the **Coastline** team’s wiki as they build an offline guide to three coastal walks. This copy is yours to edit.

## Start exploring

| Route | Distance | Field notes |
| --- | --- | --- |
| [[Lighthouse loop]] | 3.2 km | Check the fork |
| [[Salt marsh walk]] | 1.8 km | Ready to publish |
| [[Harbor steps]] | 2.4 km | Count the stairs |

Open the [[Launch plan]] for the release checklist, or see how the pages connect in the [knowledge graph](#graph).

## Try the block editor

Choose **Edit** on any page. On a new line, type \`/\` to add a block or \`[[\` to link to another page. Save, then follow your link to see its backlink.

> [!TIP]
> Search by landmark to find a walk. The [[Team handbook]] explains how to report a missing sign.`,
      },
      {
        title: "Team handbook",
        folder: "Handbook",
        body: `Coastline makes walking guides that work without a signal. Each route has two reviewers. The first walks it with the app. The second follows the written directions alone.

## Reporting a missing sign

1. Name the junction and the last landmark you could see.
2. Record the direction you were facing and what you expected.
3. Add the observation to [[Field research]] and link the route.

## Working together

Write decisions in [[Meeting notes]] and track the release in the [[Launch plan]]. New here? Read [[Your first week]] or go back to the [[Welcome to Knowledge Hub|wiki home]].`,
      },
      {
        title: "Your first week",
        folder: "Handbook",
        body: `Pair up with Jo on the [[Salt marsh walk]]. It’s short enough to try twice, once in each direction.

## Field checklist

- [ ] Download the route before you leave.
- [ ] Switch to airplane mode and check the map at each junction.
- [ ] Record anything surprising in [[Field research]].

Bring one improvement to the next review. The [[Team handbook]] explains how we record decisions.`,
      },
      {
        title: "Launch plan",
        folder: "Projects",
        body: `Our first edition covers **three coastal walks**. Walkers should be able to find every turn with their phones in airplane mode.

## Release checklist

- [x] Verify the [[Salt marsh walk]]
- [x] Add offline maps to all three routes
- [ ] Test the new trail markers on the [[Lighthouse loop]] in bright sunlight
- [ ] Confirm the stair count on [[Harbor steps]]

## Release decision

Four of five walkers lost reception near the headland. Read [[Field research]] for the original reports and [[Meeting notes]] for the decision to ship offline maps first.`,
      },
      {
        title: "Field research",
        folder: "Projects",
        body: `Five walkers tried the lighthouse route on Saturday. Four lost mobile reception near the headland. Three took the lower path by mistake.

> I could see the trail, but I couldn’t tell which fork went down to the beach.

## What changed

Sam added a distance marker before each junction on the offline map. Jo rewrote the instructions using landmarks.

## Next test

Ask two first-time walkers to find the upper path without the guide’s help. Record the results in [[Meeting notes]] and update the [[Launch plan]].`,
      },
      {
        title: "Meeting notes",
        folder: "Projects",
        body: `## Route review

Jo and Sam chose **three short walks** for the first edition. A longer fourth route can wait until someone has walked every junction without mobile reception.

| Decision | Owner | Next check |
| --- | --- | --- |
| Lead with a landmark at every fork | Jo | [[Lighthouse loop]] |
| Mark step-free paths on the map | Sam | [[Salt marsh walk]] |
| Add a stair count to every climb | Jo | [[Harbor steps]] |

The [[Field research]] report explains why offline maps moved ahead of route recording. See the [[Launch plan]] for open tasks.`,
      },
      {
        title: "Lighthouse loop",
        folder: "Routes",
        body: `**3.2 km · 55 minutes · Gravel and stone**

The loop starts at the old ferry shelter. A missing sign near the breakwater makes the first turn easy to miss.

## At the fork

1. Follow the white rail uphill until the shelter is out of sight.
2. Take the upper path past the red gate. The lower path ends at the beach.
3. Look for the lighthouse just beyond the second bench.

> [!NOTE]
> The map needs to work offline here. See [[Field research]] for the walkers’ reports.

## Next walk

For a shorter, step-free route, try the [[Salt marsh walk]].`,
      },
      {
        title: "Salt marsh walk",
        folder: "Routes",
        body: `**1.8 km · 30 minutes · Step-free boardwalk**

The path begins beside the visitor center. Keep the reed beds to your left until you reach the bird hide. Return along the same boardwalk.

## Validation log

| Check | Result |
| --- | --- |
| Wheelchair access | Level entrance at both ends |
| Offline map | All three junctions visible |
| Rest stops | Benches at 400 m and 900 m |

This is the practice walk for [[Your first week]]. For a longer loop with a climb, try [[Harbor steps]].`,
      },
      {
        title: "Harbor steps",
        folder: "Routes",
        body: `**2.4 km · 45 minutes · Steep stairs**

From the fish market, climb the stone steps to the clock tower. The long way back follows the warehouses along the quay.

## Stair count

Jo counted 86 steps. Sam counted 88, including the two shallow steps by the market door.

- [x] Agree on a starting point at the market gate
- [ ] Walk the climb again and update the [[Launch plan]]

The [[Salt marsh walk]] is the step-free alternative. Our counting convention is in [[Meeting notes]].`,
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
