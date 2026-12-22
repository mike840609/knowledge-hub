import { beforeEach, describe, expect, it, vi } from "vitest";
import { notFound } from "next/navigation";
import { DomainError } from "@/shared/domain/errors";

const getSearchPageModelMock = vi.fn();

vi.mock("@/server/search-read", () => ({
  getSearchPageModel: (...args: unknown[]) => getSearchPageModelMock(...args),
}));

import { GET } from "@/app/api/workspaces/[workspaceId]/quick-search/route";

describe("GET /api/workspaces/[workspaceId]/quick-search", () => {
  beforeEach(() => {
    getSearchPageModelMock.mockReset();
  });

  it("maps an expired session to 401 AUTH_REQUIRED with private, no-store", async () => {
    getSearchPageModelMock.mockRejectedValueOnce(new DomainError("AUTH_REQUIRED", "Sign in required."));

    const response = await GET(
      new Request("https://hub.example/api/workspaces/ws-1/quick-search?q=test"),
      { params: Promise.resolve({ workspaceId: "ws-1" }) },
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      error: { code: "AUTH_REQUIRED", message: "Sign in required." },
    });
  });

  it("maps AUTH_UNAVAILABLE and DATABASE_BUSY to 503 with private, no-store", async () => {
    getSearchPageModelMock.mockRejectedValueOnce(new DomainError("DATABASE_BUSY", "Database busy."));

    const response = await GET(
      new Request("https://hub.example/api/workspaces/ws-1/quick-search?q=test"),
      { params: Promise.resolve({ workspaceId: "ws-1" }) },
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      error: { code: "DATABASE_BUSY", message: "Database busy." },
    });
  });

  it("rethrows Next.js notFound() for an unknown workspace instead of mapping it", async () => {
    getSearchPageModelMock.mockImplementationOnce(async () => {
      notFound();
    });

    await expect(
      GET(
        new Request("https://hub.example/api/workspaces/missing-ws/quick-search?q=test"),
        { params: Promise.resolve({ workspaceId: "missing-ws" }) },
      ),
    ).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });
});
