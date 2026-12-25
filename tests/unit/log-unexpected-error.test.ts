import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { toImportErrorResponse, toWorkspaceErrorResponse } from "@/server/http-error-response";
import { DomainError } from "@/shared/domain/errors";

let error: MockInstance;
beforeEach(() => { error = vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { error.mockRestore(); });
const logged = () => error.mock.calls.flat().join("\n");

describe.each([["workspace", toWorkspaceErrorResponse], ["import", toImportErrorResponse]] as const)("an unexpected error in a %s route", (_, map) => {
  it("is answered as a bare 500 and leaves its class, code and place in the log", () => {
    const failure = Object.assign(new TypeError("boom"), { code: "ER_NO_SUCH_TABLE" });
    expect(map(failure)).toEqual({ status: 500, body: { error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } } });
    expect(error).toHaveBeenCalledOnce();
    expect(logged()).toContain("TypeError");
    expect(logged()).toContain("ER_NO_SUCH_TABLE");
    expect(logged()).toMatch(/^\s+at .*log-unexpected-error\.test/m);
  });

  it("never writes the message, even lines of it that look like stack frames", () => {
    map(new Error("INSERT 'my salary'\n    at my private note\nparameters:['secret']"));
    expect(error).toHaveBeenCalledOnce();
    expect(logged()).not.toMatch(/salary|private note|secret/);
    expect(logged()).toMatch(/^\s+at /m);
  });

  it("keeps no frames when the message cannot be found in the stack", () => {
    const failure = new Error("first");
    failure.stack = "Error: secret\n    at secret line\n    at real (file.ts:1:1)";
    map(failure);
    expect(logged()).not.toContain("secret");
  });

  it("does not repeat a code that is not a plain identifier", () => {
    map(Object.assign(new Error("x"), { code: "my secret" }));
    expect(logged()).not.toContain("my secret");
  });

  it("survives something thrown that is no Error", () => {
    expect(map("secret").status).toBe(500);
    expect(logged()).toContain("UnknownError");
    expect(logged()).not.toContain("secret");
  });

  it("stays quiet about an answer the caller can act on", () => {
    expect(map(new DomainError("WORKSPACE_NOT_FOUND", "x")).status).toBe(404);
    expect(map(new DomainError("WORKSPACE_BUSY", "x")).status).toBe(503);
    expect(error).not.toHaveBeenCalled();
  });
});
