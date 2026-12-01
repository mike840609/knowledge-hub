"use client";

import { Info } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";

/** What the skills list cannot say in a row: which agents they are installed for, and what any other agent can do. */
export function SkillsInfo() {
  return (
    <Tooltip
      side="top"
      label={
        <span className="block max-w-[18rem] whitespace-normal">
          Skills are installed for Claude Code and OpenCode, and saving task results is supported for those two. Any other agent that can run shell commands can search and read My Space, and write documents in Agent Documents, with the <code className="font-mono">knowledge-hub</code> command.
        </span>
      }
    >
      <button type="button" aria-label="About skills and supported agents" className={buttonClasses({ variant: "ghost", icon: true, size: "sm" })}>
        <Info size={14} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
