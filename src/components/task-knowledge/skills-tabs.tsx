"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { TabsList, TabsPanel, TabsRoot, TabsTab } from "@/components/ui/tabs";

// The document cycle sits beside the list, outside the tab panels. Both
// should show exactly what to type, including on a change of layout.
const SkillTab = createContext<{ value: string; onValueChange: (value: string) => void } | null>(null);

export function SkillTabProvider({ children }: { children: ReactNode }) {
  const [value, onValueChange] = useState("agent");
  return <SkillTab.Provider value={{ value, onValueChange }}>{children}</SkillTab.Provider>;
}

export function useSkillPrefix() {
  return useContext(SkillTab)?.value === "codex" ? "$" : "/";
}

/**
 * Each panel is server-rendered. Keep the original slash commands selected on first load.
 */
export function SkillsTabs({ agent, codex, terminal }: { agent: ReactNode; codex: ReactNode; terminal: ReactNode }) {
  const tab = useContext(SkillTab);
  return (
    <TabsRoot {...(tab ?? { defaultValue: "agent" })}>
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
