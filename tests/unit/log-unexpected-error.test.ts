import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { toImportErrorResponse, toWorkspaceErrorResponse } from "@/server/http-error-response";
import { mapDatabaseError } from "@/infrastructure/database/mariadb/repositories/shared";
import { savedShareHttp } from "@/server/saved-share-http";
import { taskExportHttp } from "@/server/task-export-http";
import { DomainError } from "@/shared/domain/errors";
import { inspect } from "node:util";
import { SqlError } from "mariadb";

vi.mock("@/server/composition", () => ({ applicationServices: () => ({ establishTrustedCaller: async () => { throw new TypeError("secret"); } }) }));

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

  it("says what a database error was before the repository wrapped it, and none of its text", () => {
    const failure = new SqlError("(conn:1) Unknown column\nsql: INSERT 'my salary'\n    at secret (file.ts:1:1) - parameters:['secret']", "INSERT 'my salary'", false, undefined, "42S22", 1054);
    const wrapped = mapDatabaseError(failure);
    map(wrapped);
    expect(error).toHaveBeenCalledOnce();
    expect(logged()).toMatch(/from SqlError ER_BAD_FIELD_ERROR\n\s+at .*log-unexpected-error\.test/);
    expect(logged()).not.toMatch(/salary|secret/);
    // Whoever prints the wrapper whole sees no more than before.
    expect(inspect(wrapped, { depth: 9 })).not.toContain("sqlState");
  });

  it("names the class and place of a bug inside a transaction", () => {
    map(mapDatabaseError(new TypeError("secret")));
    expect(logged()).toMatch(/from TypeError -\n\s+at .*log-unexpected-error\.test/);
    expect(logged()).not.toContain("secret");
  });

  it("follows causes, never into a loop, and writes nothing of a cause that is no Error", () => {
    const loop = new RangeError("secret");
    loop.cause = loop;
    map(loop);
    map(new Error("x", { cause: { message: "secret" } }));
    map(new AggregateError([new Error("secret")], "x"));
    expect(error).toHaveBeenCalledTimes(3);
    expect(logged()).toContain("RangeError");
    expect(logged()).not.toContain("secret");
  });

  it.each(["", "Query failed"])("keeps no frames when the message became %j after the stack was written", (message) => {
    const failure = new Error("Query failed: x\n    at SECRET (file.ts:1:1)");
    expect(failure.stack).toContain("SECRET");
    failure.message = message;
    map(failure);
    expect(logged()).not.toContain("SECRET");
  });

  it("does not treat a cached message shortened at a newline as a stack frame", () => {
    const failure = new Error("Query failed\n    at SECRET (file.ts:1:1)");
    expect(failure.stack).toContain("SECRET");
    failure.message = "Query failed";
    map(failure);
    expect(logged()).not.toContain("SECRET");
  });

  it("restores the server formatter after a stack getter fails", () => {
    const original = Error.prepareStackTrace;
    const failure = Object.defineProperty(new Error(), "stack", { get() { throw new Error("private"); } });
    expect(map(failure).status).toBe(500);
    expect(Error.prepareStackTrace).toBe(original);
    expect(logged()).not.toContain("private");
  });

  it("still returns the generic response when logging fails", () => {
    error.mockImplementationOnce(() => { throw new Error("logging unavailable"); });
    expect(map(new Error("private"))).toEqual({ status: 500, body: { error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } } });
  });

  it("keeps the frames of an error without a message", () => {
    map(new Error());
    expect(logged()).toMatch(/^\s+at .*log-unexpected-error\.test/m);
  });

  it.each([
    ["a name that is not one", { name: "SECRET\nx" }],
    ["a stack that is no text", { stack: 7 }],
    ["a code that throws", { get code() { throw new Error("SECRET"); } }],
    ["a symbol for a name", { name: Symbol("SECRET") }],
  ])("still answers, and says nothing of it, for %s", (_name, properties) => {
    expect(map(Object.defineProperties(new Error("x"), Object.getOwnPropertyDescriptors(properties))).status).toBe(500);
    expect(error).toHaveBeenCalledOnce();
    expect(logged()).not.toContain("SECRET");
  });

  it("stays quiet about an answer the caller can act on", () => {
    expect(map(new DomainError("WORKSPACE_NOT_FOUND", "x")).status).toBe(404);
    expect(map(new DomainError("WORKSPACE_BUSY", "x")).status).toBe(503);
    expect(error).not.toHaveBeenCalled();
  });
});

it.each([["saved-share", savedShareHttp], ["task-export", taskExportHttp]] as const)("a %s request that fails unexpectedly is logged once", async (_, http) => {
  const response = await http(new Request("http://hub.test/api"), async () => ({}));
  expect(response.status).toBe(500);
  expect(error).toHaveBeenCalledOnce();
  expect(logged()).toContain("TypeError");
  expect(logged()).not.toContain("secret");
});
