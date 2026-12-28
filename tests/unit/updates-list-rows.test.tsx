import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { UpdatesList } from "@/components/knowledge/updates-list";
import type { FolderUpdatesPage } from "@/modules/personal/application/list-folder-updates";

function change(id: string, title: string, unread: boolean, label: "ADDED" | "UPDATED") {
  return { id, documentId: `doc-${id}`, title, unread, labels: [label], sourcePath: `${id}.md`, afterRevisionNo: 2 };
}

function page(changes: ReturnType<typeof change>[]): FolderUpdatesPage {
  return {
    runs: [
      {
        run: { id: "run-1", sourceId: "src-1", startedAt: new Date("2026-10-22T00:00:00Z"), completedAt: new Date("2026-10-22T00:00:00Z") },
        sourceName: "Team folder",
        changes,
        totalChanges: changes.length,
        added: 1,
        updated: 1,
        firstImport: false,
      },
    ],
    nextCursor: null,
  } as unknown as FolderUpdatesPage;
}

function rowFor(html: string, title: string) {
  const anchor = html.split("<a ").find((part) => part.includes(`>${title}</span>`));
  if (!anchor) throw new Error(`no row for ${title}`);
  return anchor;
}

describe("Updates rows", () => {
  const html = renderToStaticMarkup(
    <UpdatesList workspaceId="ws" page={page([change("a", "Fresh guide", true, "ADDED"), change("b", "Seen guide", false, "UPDATED")])} />,
  );

  it("marks an unread change with a dot and says Unread to assistive technology", () => {
    const row = rowFor(html, "Fresh guide");
    expect(row).toContain("rounded-full bg-kh-primary");
    expect(row).toContain('<span class="sr-only"> · Unread</span>');
    expect(row).toContain(">Added<");
  });

  it("says nothing about a read change and draws no dot", () => {
    const row = rowFor(html, "Seen guide");
    expect(row).not.toContain("bg-kh-primary");
    expect(row).not.toContain("Unread");
    expect(row).not.toMatch(/>\s*Read\s*</);
    expect(row).toContain(">Updated<");
  });

  it("writes titles and the run heading in text colour, not link colour", () => {
    expect(rowFor(html, "Fresh guide")).toContain("text-kh-text");
    expect(rowFor(html, "Fresh guide")).not.toContain("text-kh-link");
    expect(html).toContain('text-body font-medium text-kh-text">Team folder · Added 1, updated 1</span>');
    expect(html).toMatch(/href="\/w\/ws\/sources\/src-1\/runs\/run-1">View sync result</);
  });

  it("shows an empty list as every other empty list: centred, titled, with its action", () => {
    const empty = renderToStaticMarkup(<UpdatesList workspaceId="ws" page={{ runs: [], nextCursor: null }} />);
    expect(empty).toContain("text-center");
    expect(empty).toMatch(/<h2[^>]*>No recorded folder changes to show\.<\/h2>/);
    expect(empty).toContain('data-illustration="updates"');
    expect(empty).toContain(">Manage folders</a>");
    const filtered = renderToStaticMarkup(<UpdatesList workspaceId="ws" page={{ runs: [], nextCursor: null }} filters={{ unreadOnly: true }} />);
    expect(filtered).toContain("text-center");
    expect(filtered).not.toContain("data-illustration");
  });

  it("still links each change to the revision it produced", () => {
    expect(rowFor(html, "Fresh guide")).toContain('href="/w/ws/knowledge/src-1/doc-a?revision=2"');
  });

  it("does not write a count of nothing", () => {
    const one = page([change("a", "Fresh guide", true, "ADDED")]);
    Object.assign(one.runs[0], { added: 36, updated: 0 });
    expect(renderToStaticMarkup(<UpdatesList workspaceId="ws" page={one} />)).toMatch(/Team folder · Added 36</);
    Object.assign(one.runs[0], { added: 0, updated: 2 });
    expect(renderToStaticMarkup(<UpdatesList workspaceId="ws" page={one} />)).toMatch(/Team folder · Updated 2</);
  });

  it("folds each sync, and starts with a folder's first import folded", () => {
    const both = page([change("a", "Fresh guide", true, "ADDED")]);
    both.runs.push({ ...both.runs[0], run: { ...both.runs[0].run, id: "run-0" }, firstImport: true });
    const drawn = renderToStaticMarkup(<UpdatesList workspaceId="ws" page={both} />);
    expect(drawn.match(/<details/g)).toHaveLength(2);
    expect(drawn.match(/<details[^>]*open/g)).toHaveLength(1);
    expect(drawn).toContain("First import");
  });
});
