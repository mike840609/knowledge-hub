"use client";

import { Repeat } from "lucide-react";
import { useSkillPrefix } from "./skills-tabs";

const READ = "var(--kh-success)";
// Accent as text is `link`: `primary` is a fill behind white text and too dark to read as text in dark.
const WRITE = "var(--kh-link)";

const NODES = [
  { x: 4, y: 4, n: 1, label: "hub-push", mono: true, access: "Write", color: WRITE },
  { x: 184, y: 4, n: 2, label: "Share in the Hub", mono: false, access: "You", color: undefined },
  { x: 184, y: 100, n: 3, label: "hub-feedback", mono: true, access: "Read", color: READ },
  { x: 4, y: 100, n: 4, label: "hub-revise", mono: true, access: "Local edit", color: undefined },
] as const;

/**
 * The document cycle on the Agents page, drawn: push, share, read feedback, revise, and back to push. Natural size
 * 320px, shrinking with the column; colours are the page's tokens (Read and Write as in `AgentDiagram`), so it follows
 * light and dark. It is the only place the steps are listed in order; its label reads them.
 */
export function SkillCycleDiagram() {
  const prefix = useSkillPrefix();
  return (
    <figure className="space-y-2">
      <div className="py-1.5"><Cycle prefix={prefix} /></div>
      <figcaption className="flex items-start gap-1.5 text-caption text-kh-text-muted">
        <Repeat size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
        Repeat {prefix}hub-push to save the revision.
      </figcaption>
    </figure>
  );
}

function Cycle({ prefix }: { prefix: string }) {
  return (
    <svg viewBox="0 0 320 150" width="320" role="img" aria-label={`The document cycle: 1 ${prefix}hub-push uploads the file, 2 you share it in the Hub and reviewers comment, 3 ${prefix}hub-feedback reads the discussions, 4 ${prefix}hub-revise revises the local file, then back to 1.`} className="block h-auto max-w-full fill-kh-text-muted text-kh-text" fontFamily="inherit" fontSize="12">
      <defs>
        <marker id="skill-cycle-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0L8 4L0 8z" fill="context-stroke" />
        </marker>
      </defs>
      {NODES.map((node) => (
        <g key={node.n}>
          <rect x={node.x} y={node.y} width="132" height="46" rx="6" className="fill-kh-bg stroke-kh-border" strokeDasharray={node.access === "You" ? "4 3" : undefined} />
          <text x={node.x + 10} y={node.y + 20}>{node.n}</text>
          <text x={node.x + 24} y={node.y + 20} fontSize="12" className={node.mono ? "fill-kh-text font-mono" : "fill-kh-text"}>{node.mono ? prefix : ""}{node.label}</text>
          <text x={node.x + 24} y={node.y + 36} fontWeight="500" fill={node.color}>{node.access}</text>
        </g>
      ))}
      <g className="fill-none stroke-kh-text-muted" strokeWidth="1" markerEnd="url(#skill-cycle-arrow)">
        <path d="M138 27 L182 27" />
        <path d="M250 52 L250 98" />
        <path d="M182 123 L138 123" />
        <path d="M70 98 L70 52" />
      </g>
      <text x="160" y="80" textAnchor="middle">repeat</text>
    </svg>
  );
}
