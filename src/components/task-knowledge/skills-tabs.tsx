"use client";

import type { ReactNode } from "react";
import { TabsList, TabsPanel, TabsRoot, TabsTab } from "@/components/ui/tabs";

/**
 * The Skills list in its two spellings: what to type to an agent, and what to type in a shell
 * (2026-12-09-agents-terminal-usage-design.md). Both lists are rendered by the server and passed in; this holds only
 * which one is showing. Agent skills is the default, and the choice is not kept across a reload.
 */
export function SkillsTabs({ agent, terminal }: { agent: ReactNode; terminal: ReactNode }) {
  return (
    <TabsRoot defaultValue="agent">
      <TabsList aria-label="How to run a skill">
        <TabsTab value="agent">Agent skills</TabsTab>
        <TabsTab value="terminal">Terminal</TabsTab>
      </TabsList>
      <TabsPanel value="agent">{agent}</TabsPanel>
      <TabsPanel value="terminal">{terminal}</TabsPanel>
    </TabsRoot>
  );
}
