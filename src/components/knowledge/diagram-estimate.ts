// Layout hints only. Mermaid still decides what can be drawn and its final
// dimensions. Bound the work even for a malformed or cyclic flowchart.
function flowHeight(lines: string[], horizontal: boolean) {
  const next = new Map<string, Set<string>>();
  const incoming = new Map<string, number>();
  let diamonds = 0;
  for (const line of lines) {
    const chain = line.split("-->").flatMap(part => part.split(/---|==>|-\.->/));
    if (chain.length < 2) continue;
    let previous: string | undefined;
    for (const part of chain) {
      const id = /^\s*(?:\|[^|]*\|\s*)?([\w-]+)/.exec(part)?.[1];
      if (!id) break;
      if (!next.has(id)) {
        if (next.size >= 200) return 640;
        next.set(id, new Set());
        incoming.set(id, 0);
      }
      if (part.includes("{")) diamonds++;
      if (previous && !next.get(previous)!.has(id)) {
        next.get(previous)!.add(id);
        incoming.set(id, incoming.get(id)! + 1);
      }
      previous = id;
    }
  }
  let level = [...next.keys()].filter(id => !incoming.get(id));
  let depth = 0, breadth = 0;
  while (level.length) {
    depth++;
    breadth = Math.max(breadth, level.length);
    const children: string[] = [];
    for (const id of level) for (const child of next.get(id)!) {
      const count = incoming.get(child)! - 1;
      incoming.set(child, count);
      if (!count) children.push(child);
    }
    level = children;
  }
  if (!depth) return 240;
  // A single-line node plus the default rank gap takes about 104px.
  // Decisions need more vertical room than rectangular labels.
  return horizontal ? 32 + breadth * 104 : 16 + depth * 104 + Math.min(2, diamonds) * 120;
}

export function estimateDiagramHeight(text: string) {
  if (text.length > 10000) return 240;
  const lines = text.trim().split(/[\n;]/).map(line => line.trim()).filter(line => line && !line.startsWith("%%"));
  const header = lines[0] ?? "";
  let height = 240;
  if (/^(?:graph|flowchart)\b/.test(header)) {
    height = flowHeight(lines, /\b(?:LR|RL)\b/.test(header));
  } else if (header === "sequenceDiagram") {
    const messages = lines.filter(line => /(?:--?|==?)[>)x]+/.test(line)).length;
    const notes = lines.filter(line => /^note\s/i.test(line)).length;
    height = 230 + messages * 65 + notes * 60;
  } else if (header === "gantt") {
    height = 140 + lines.filter(line => line.includes(":")).length * 24;
  } else if (header === "classDiagram") {
    const classes = lines.filter(line => /^class\s/.test(line)).length;
    const members = lines.filter(line => /^[+#~-]/.test(line)).length;
    height = 110 + Math.ceil(classes / 3) * 105 + members * 24;
  }
  return Math.max(160, Math.min(640, height));
}

// This fingerprint selects a numeric CSS hint only. It is never a cache key
// for an image. No source, SVG or pathname is put into session storage.
export function diagramHintId(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}
