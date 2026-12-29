"use client";

import type { ReactNode } from "react";
import { TabsList, TabsPanel, TabsRoot, TabsTab } from "@/components/ui/tabs";

/**
 * Each panel is server-rendered. Keep the original slash commands selected on first load.
 */
export function SkillsTabs({ agent, codex, terminal }: { agent: ReactNode; codex: ReactNode; terminal: ReactNode }) {
  return (
    <TabsRoot defaultValue="agent">
      <TabsList aria-label="How to run a skill">
        <TabsTab value="agent">Claude Code / OpenCode</TabsTab>
        <TabsTab value="codex">Codex</TabsTab>
        <TabsTab value="terminal">Terminal</TabsTab>
      </TabsList>
      <TabsPanel value="agent">{agent}</TabsPanel>
      <TabsPanel value="codex">{codex}</TabsPanel>
      <TabsPanel value="terminal">{terminal}</TabsPanel>
    </TabsRoot>
  );
}
