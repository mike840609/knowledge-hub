import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";

/**
 * A ProseMirror node is immutable. Cache Milkdown's output by identity, never by
 * position or source offsets (both can change on a move or a paste).
 *
 * Only independent, single-line paragraphs and ATX headings have a fixed join
 * of one blank line. Lists, block markers, references, HTML, breaks and empty
 * paragraphs can depend on neighbours. Leave those documents to Milkdown.
 */
export function snapshotCache() {
  const lines = new WeakMap<ProseNode, string>();
  const headings = new WeakMap<ProseNode, string>();
  const batchSize = 48;

  function independent(node: ProseNode) {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return false;
    if (node.attrs.blockId || !node.childCount) return false;
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (!child.isText || /[\r\n]/.test(child.text!)) return false;
    }
    return true;
  }

  function missing(doc: ProseNode) {
    if (doc.childCount < 100) return;
    const fresh: ProseNode[] = [];
    for (let i = 0; i < doc.childCount; i++) {
      const node = doc.child(i);
      if (lines.has(node)) continue;
      if (!independent(node)) return;
      fresh.push(node);
    }
    return fresh;
  }

  function remember(nodes: ProseNode[], markdown: string) {
    if (!markdown.endsWith("\n")) return false;
    const parts = markdown.slice(0, -1).split("\n\n");
    if (parts.length !== nodes.length || parts.some(part => !part || /[\r\n]/.test(part))) return false;
    nodes.forEach((node, index) => lines.set(node, parts[index]));
    return true;
  }

  type Serialize = (doc: ProseNode) => string;
  function cacheBatch(doc: ProseNode, batch: ProseNode[], serialize: Serialize) {
    try {
      return remember(batch, serialize(doc.copy(Fragment.fromArray(batch))));
    } catch {
      // A failed partial read must still allow a synchronous whole-document save.
      return false;
    }
  }

  function read(doc: ProseNode, serialize: Serialize) {
    const fresh = missing(doc);
    if (!fresh) return serialize(doc);
    // Milkdown copies its growing child list as it serializes. Reuse the
    // independent-block batches on a cold long note and on bulk replacement.
    if (fresh.length === doc.childCount && fresh.length < 1000) {
      const markdown = serialize(doc);
      remember(fresh, markdown);
      return markdown;
    }
    for (let i = 0; i < fresh.length; i += batchSize) {
      if (!cacheBatch(doc, fresh.slice(i, i + batchSize), serialize)) return serialize(doc);
    }
    const parts: string[] = [];
    doc.forEach(node => parts.push(lines.get(node)!));
    return parts.join("\n\n") + "\n";
  }

  // Prepare a large insertion across tasks before the debounced autosave.
  // Blur, explicit save and teardown still call read() synchronously.
  async function prepare(doc: ProseNode, serialize: Serialize, current: () => boolean) {
    const fresh = missing(doc);
    if (!fresh || fresh.length <= batchSize) return;
    for (let i = 0; i < fresh.length; i += batchSize) {
      if (!current()) return;
      const batch = fresh.slice(i, i + batchSize);
      if (!cacheBatch(doc, batch, serialize)) return;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  function headingKey(doc: ProseNode) {
    const parts: string[] = [];
    doc.forEach(node => {
      if (node.isTextblock && node.type.name !== "heading") return;
      let key = headings.get(node);
      if (key === undefined) {
        const nested: string[] = [];
        if (node.type.name === "heading") nested.push(JSON.stringify(node.toJSON()));
        else node.descendants(child => {
          if (child.type.name === "heading") nested.push(JSON.stringify(child.toJSON()));
          return !child.isTextblock;
        });
        key = nested.join(",");
        headings.set(node, key);
      }
      if (key) parts.push(key);
    });
    return "[" + parts.join(",") + "]";
  }
  return { read, prepare, headingKey };
}
