// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentHeader } from "@/components/knowledge/document-header";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

const baseProps = {
  breadcrumb: [{ label: "Home", href: "/w/w1/knowledge" }],
  title: "First",
  status: "ACTIVE" as const,
  updatedAt: new Date("2026-10-01T00:00:00.000Z"),
  revisionBanner: null,
  onShareClick: null,
  readOnly: false,
  syncHref: null,
  contentOwnsTitle: false,
};

type HeaderProps = Parameters<typeof DocumentHeader>[0];

async function renderHeader(props: Partial<HeaderProps>) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<DocumentHeader {...baseProps} {...props} />);
  });
  return { host, root };
}

it("renders Details and link-summary buttons when the three props are provided", async () => {
  const { host, root } = await renderHeader({
    onDetailsClick: vi.fn(),
    linkSummary: "3 backlinks",
    onLinksClick: vi.fn(),
  });
  try {
    expect(host.querySelector('button[aria-label="Details"]')).not.toBeNull();
    expect(host.textContent).toContain("3 backlinks");
    expect(host.querySelector("h1")?.textContent).toBe("First");
  } finally {
    await act(async () => root.unmount());
  }
});

it("omits Details and link-summary buttons when the three props are absent", async () => {
  const { host, root } = await renderHeader({});
  try {
    expect(host.querySelector('button[aria-label="Details"]')).toBeNull();
    expect(host.textContent).not.toContain("backlinks");
    // Header still renders breadcrumb/title/meta.
    expect(host.querySelector("h1")?.textContent).toBe("First");
    expect(host.querySelector("nav")).not.toBeNull();
    expect(host.querySelector("time")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});

// Launcher audit: the reader's title is an editable field (editable-document passes a
// textarea as `titleControl`), so a document whose markdown has no `#` line rendered with no
// heading at all — nothing for a screen reader to navigate by, and no h1 for a crawler.
it("still heads the page when the title is an editable field", async () => {
  const { host, root } = await renderHeader({
    titleControl: <textarea aria-label="Title" name="title" defaultValue="First" />,
  });
  try {
    const heading = host.querySelector("h1");
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(heading?.textContent).toBe("First");
    // The field is the visible title; the heading is for assistive tech only.
    expect(heading?.className).toContain("sr-only");
  } finally {
    await act(async () => root.unmount());
  }
});

// A frontmatter title wins the resolver even when the markdown opens with its own `#` heading, so
// a field and the article's heading can both be present. The hidden heading must not join it: one
// page, one h1 — the one the reader sees in the text.
it("adds no second heading when the markdown already opens with one", async () => {
  const { host, root } = await renderHeader({
    titleControl: <textarea aria-label="Title" name="title" defaultValue="Expense rules" />,
    contentOwnsTitle: true,
  });
  try {
    expect(host.querySelectorAll("h1")).toHaveLength(0);
    expect(host.querySelector("textarea")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});

// Launcher audit: "Updated 10 days ago" and "Click anywhere in the text to edit." sat in one
// row with only a flex gap between them, so the meta line read as one run-on sentence.
it("separates the edit hint from the update time", async () => {
  const { host, root } = await renderHeader({ editHint: "Click anywhere in the text to edit." });
  try {
    const meta = host.querySelector("time")!.parentElement!;
    const separator = meta.querySelector("[aria-hidden='true']");
    expect(separator?.textContent).toBe("·");
    const text = meta.textContent ?? "";
    expect(text.indexOf("·")).toBeGreaterThan(text.indexOf("Updated"));
    expect(text.indexOf("Click anywhere")).toBeGreaterThan(text.indexOf("·"));
    // The dot is for the eye; a comma is what a screen reader hears between the two runs.
    expect(meta.querySelector(".sr-only")?.textContent).toContain(",");
  } finally {
    await act(async () => root.unmount());
  }
});

// Editor page polish spec, decision 1: the line is the same before and after the editor takes the hint
// away, so the count is always there and the hint only follows it.
it("shows the word count with the edit hint, and the hint after it", async () => {
  const { host, root } = await renderHeader({ editHint: "Click anywhere in the text to edit.", wordCount: 87 });
  try {
    const text = host.querySelector("time")!.parentElement!.textContent ?? "";
    expect(text).toContain("87 words");
    expect(text.indexOf("87 words")).toBeLessThan(text.indexOf("Click anywhere"));
  } finally {
    await act(async () => root.unmount());
  }
});

it("puts the meta line under the header's title, and leaves it to the article when the article owns the title", async () => {
  const props = { readOnly: true, syncHref: "/w/w1/sources/s1/update", linkSummary: "3 backlinks", onLinksClick: vi.fn() };
  const under = await renderHeader(props);
  try {
    expect(under.host.querySelector("h1")?.compareDocumentPosition(under.host.querySelector("[data-document-meta]")!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(under.host.textContent).toContain("Read only");
  } finally {
    await act(async () => under.root.unmount());
  }
  const owned = await renderHeader({ ...props, contentOwnsTitle: true, metaAfterTitle: true });
  try {
    expect(owned.host.querySelector("[data-document-meta]")).toBeNull();
    expect(owned.host.textContent).not.toContain("Updated");
  } finally {
    await act(async () => owned.root.unmount());
  }
});

it("draws Share as an icon button with no visible word, named for assistive tech", async () => {
  const { host, root } = await renderHeader({ onShareClick: vi.fn() });
  try {
    expect(host.querySelector('button[aria-label="Share link…"]')?.textContent).toBe("");
  } finally {
    await act(async () => root.unmount());
  }
});

it("lists how the page is shown first, apart from the document's own actions", async () => {
  const actions = [
    { id: "document.copy-link", label: "Copy link", group: "document", icon: "copy-link", section: "keep", surfaces: ["row"], effect: { kind: "copy-link", href: "/w/w1/knowledge/s1/d1" } },
    { id: "document.archive", label: "Archive document", group: "document", icon: "archive", section: "remove", surfaces: ["row"], effect: { kind: "command", command: "document.archive", documentId: "d1", sourceId: "s1" } },
  ] as unknown as NonNullable<HeaderProps["actions"]>;
  const focusMode = { active: false, toggle: vi.fn() } as unknown as HeaderProps["focusMode"];
  const { root } = await renderHeader({ actions, onRunAction: vi.fn(), focusMode, showFullWidth: true });
  try {
    await act(async () => (document.querySelector('[aria-label="Document actions"]') as HTMLElement).click());
    const rows = [...document.querySelectorAll('[role="menu"] [role^="menuitem"], [role="menu"] [role="separator"]')];
    expect(rows.map((row) => (row.getAttribute("role") === "separator" ? "—" : row.textContent?.trim()))).toEqual([
      "Focus mode",
      "Full width",
      "—",
      "Copy link",
      "—",
      "Archive document",
    ]);
    // Each toggle leads with its icon, like the rows under it, and keeps its check at the row's end.
    for (const toggle of document.querySelectorAll('[role="menuitemcheckbox"]')) {
      expect(toggle.firstElementChild?.tagName.toLowerCase()).toBe("svg");
      expect(toggle.lastElementChild?.hasAttribute("data-menu-check")).toBe(true);
    }
  } finally {
    await act(async () => root.unmount());
  }
});

describe("an archived page", () => {
  const line = (host: HTMLElement) => host.querySelector("[data-archived-line]");

  it("says so on a line of its own above the title, with Restore beside it", async () => {
    let finish = () => {};
    const onRestore = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { host, root } = await renderHeader({ status: "ARCHIVED", onRestore, beforeTitle: <span data-page-icon="" /> });
    try {
      expect(line(host)?.textContent).toContain("This document is archived.");
      expect(line(host)!.compareDocumentPosition(host.querySelector("[data-page-icon]")!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(line(host)!.compareDocumentPosition(host.querySelector("h1")!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      // Once, not again in the line under the title.
      expect(host.querySelector("[data-document-meta]")?.textContent).not.toContain("rchived");
      const restore = line(host)!.querySelector("button")!;
      expect(restore.textContent).toBe("Restore");
      await act(async () => restore.click());
      await act(async () => restore.click());
      expect(onRestore).toHaveBeenCalledTimes(1);
      expect(restore.textContent).toBe("Restoring…");
      await act(async () => finish());
      expect(restore.textContent).toBe("Restore");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("says it above a title the article holds, too", async () => {
    const { host, root } = await renderHeader({ status: "ARCHIVED", contentOwnsTitle: true, metaAfterTitle: true });
    try {
      expect(line(host)?.textContent).toBe("This document is archived.");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("names the source when that is what was archived, and leads to it instead", async () => {
    const { host, root } = await renderHeader({ status: "ARCHIVED", sourceStatus: "ARCHIVED", sourceHref: "/sources/s1", onRestore: vi.fn() });
    try {
      expect(line(host)?.textContent).toContain("This document’s source is archived.");
      expect(line(host)!.querySelector("button")).toBeNull();
      expect(line(host)!.querySelector("a")?.getAttribute("href")).toBe("/sources/s1");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("offers nothing to a reader who may not put it back, and says nothing of an active page", async () => {
    const archived = await renderHeader({ status: "ARCHIVED" });
    try {
      expect(line(archived.host)?.querySelector("button, a")).toBeNull();
    } finally {
      await act(async () => archived.root.unmount());
    }
    const active = await renderHeader({ onRestore: vi.fn() });
    try {
      expect(line(active.host)).toBeNull();
    } finally {
      await act(async () => active.root.unmount());
    }
  });
});

// Fixes from the interface review, §11 (2026-12-27): on a phone the header keeps Share, Comments and the menu.
describe("the header's narrow form", () => {
  const actions = [{ id: "document.copy-link", label: "Copy link", group: "document", icon: "copy-link", section: "keep", surfaces: ["row"], effect: { kind: "copy-link", href: "/d/1" } }] as unknown as NonNullable<HeaderProps["actions"]>;
  const focusMode = { active: false, toggle: vi.fn() } as unknown as HeaderProps["focusMode"];

  it("has Markdown source and Details in the menu as well, where they do what their buttons do", async () => {
    const [toggle, details] = [vi.fn(), vi.fn()];
    const { host, root } = await renderHeader({ actions, onRunAction: vi.fn(), focusMode, onDetailsClick: details, markdownSource: { shown: true, disabled: false, toggle } });
    try {
      const button = host.querySelector<HTMLButtonElement>('button[aria-label="Markdown source"]')!;
      expect(button.getAttribute("aria-pressed")).toBe("true");
      await act(async () => button.click());
      expect(toggle).toHaveBeenCalledTimes(1);
      const open = () => act(async () => (host.querySelector('[aria-label="Document actions"]') as HTMLElement).click());
      const row = (name: string) => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((item) => item.textContent?.trim() === name)!;
      await open();
      expect([...document.querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent?.trim())).toEqual(["Focus mode", "Full width", "Markdown source", "Details", "Copy link"]);
      expect(row("Markdown source").getAttribute("aria-checked")).toBe("true");
      await act(async () => row("Markdown source").click());
      expect(toggle).toHaveBeenCalledTimes(2);
      await open();
      await act(async () => row("Details").click());
      expect(details).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("says why the Markdown cannot be shown, and does not show it from the menu either", async () => {
    const toggle = vi.fn();
    const { host, root } = await renderHeader({ actions, onRunAction: vi.fn(), focusMode, markdownSource: { shown: false, disabled: true, reason: "Markdown source is available once the editor loads", toggle } });
    try {
      const button = host.querySelector<HTMLButtonElement>('button[aria-label="Markdown source"]')!;
      expect(button.title).toBe("Markdown source is available once the editor loads");
      expect(button.disabled || button.getAttribute("aria-disabled") === "true").toBe(true);
      await act(async () => (host.querySelector('[aria-label="Document actions"]') as HTMLElement).click());
      const row = [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].find((item) => item.textContent?.trim() === "Markdown source")!;
      expect(row.getAttribute("aria-disabled")).toBe("true");
      await act(async () => row.click());
      expect(toggle).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
    }
  });
});
