import { describe, expect, it } from "vitest";
import { userGuideContent } from "@/components/help/user-guide-content";

describe("user guide: agent read access", () => {
  for (const locale of ["en", "zh-TW"] as const) {
    it(`${locale} Tasks section names the read commands, their limits and how to stop them`, () => {
      const tasks = userGuideContent(locale).sections.find(section => section.id === "tasks");
      const text = JSON.stringify(tasks?.details);
      for (const command of ["/hub-search", "/hub-read"]) expect(text).toContain(command);
      expect(text).toContain("Team");
      expect(text).toContain("Revoke");
      for (const command of ["/hub-push", "/hub-feedback", "/hub-revise"]) expect(text).toContain(command);
      expect(text).toContain(locale === "en" ? "create and update documents in Agent Documents (/hub-push) and changes no other document" : "只能在 My Space 的 Agent Documents 中建立與更新文件");
      expect(text).toContain(locale === "en" ? "Recipients discuss, owner edits." : "收件者討論，只有你能編輯");
      expect(text).toContain("KM_REVIEW_WRITES_ENABLED");
      // The same token from a terminal (2026-12-09-agents-terminal-usage-design.md).
      expect(text).toContain("knowledge-hub --help");
      expect(text).toContain("knowledge-hub search <words>");
      expect(text).not.toContain(locale === "en" ? "only reads" : "只能讀");
    });
  }
});
