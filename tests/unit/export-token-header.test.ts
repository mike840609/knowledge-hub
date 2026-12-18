import { describe, expect, it } from "vitest";
import { readExportToken } from "@/lib/export-token-header";

describe("readExportToken", () => {
  it("reads the Linkwell header", () => {
    expect(readExportToken(new Headers({ "x-linkwell-export-token": "a" }))).toBe("a");
  });
  it("still reads the Knowledge Hub header", () => {
    expect(readExportToken(new Headers({ "x-knowledge-hub-export-token": "b" }))).toBe("b");
  });
  it("prefers the Linkwell header when both are sent", () => {
    expect(readExportToken(new Headers({ "x-linkwell-export-token": "a", "x-knowledge-hub-export-token": "b" }))).toBe("a");
  });
  it("falls back when the Linkwell header is empty", () => {
    expect(readExportToken(new Headers({ "x-linkwell-export-token": "", "x-knowledge-hub-export-token": "b" }))).toBe("b");
  });
  it("answers null with neither", () => {
    expect(readExportToken(new Headers())).toBeNull();
  });
});
