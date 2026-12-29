import { describe, expect, it, vi } from "vitest";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { SearchTimeoutError } from "@/modules/knowledge/domain/errors";
import { WorkspaceNotFoundError } from "@/modules/workspaces/domain/errors";
import type { applicationServices as ApplicationServicesFn } from "@/server/composition";

vi.mock("@/server/composition", () => ({ applicationServices: vi.fn() }));

import { applicationServices } from "@/server/composition";
import { getSearchPageModel } from "@/server/search-read";

type Services = ReturnType<typeof ApplicationServicesFn>;

const WORKSPACE_ID = "0199f400-0000-7000-8000-0000000004b1";
const caller = callerFromIdentity({ id: "0199f400-0000-7000-8000-0000000004b2", emp_id: "P4-READ", name: "Reader", org_code: "HRSD" });
const navigationItem = { id: WORKSPACE_ID, name: "Workspace", type: "PERSONAL" as const, lifecycleState: "ACTIVE" as const };
const baseInput = { q: "needle", sourceId: null, includeArchived: false, page: 1 };

function fakeServices(overrides: {
  workspaceState?: () => Promise<unknown>;
  search?: () => Promise<unknown>;
}): Services {
  return {
    establishTrustedCaller: vi.fn(async () => ({ caller })),
    workspaceAccess: {
      navigation: vi.fn(async () => ({ items: [navigationItem] })),
      workspaceState: overrides.workspaceState ?? vi.fn(async () => ({ workspace: navigationItem, effectiveCapabilities: [], actions: { canSearch: true } })),
    },
    queries: { listSources: vi.fn(async () => []), hasDocumentsIncludingArchived: vi.fn(async () => false) },
    personalPreferences: { get: vi.fn(async () => ({ value: { completed: true } })) },
    search: { search: overrides.search ?? vi.fn(async () => { throw new Error("not configured"); }) },
  } as unknown as Services;
}

async function notFoundDigest(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { digest?: string }).digest;
  }
}

describe("getSearchPageModel timeout handling (§6.6, §11)", () => {
  it("returns timedOut: true instead of throwing when the search repository times out", async () => {
    vi.mocked(applicationServices).mockReturnValue(fakeServices({
      search: vi.fn(async () => { throw new SearchTimeoutError(); }),
    }));

    const model = await getSearchPageModel(WORKSPACE_ID, baseInput);

    expect(model.timedOut).toBe(true);
    expect(model.result).toBeNull();
  });

  it("returns a real result and timedOut: false on the non-timeout path", async () => {
    const result = { terms: ["needle"], hits: [], page: 1, hasNext: false, tooLong: false };
    vi.mocked(applicationServices).mockReturnValue(fakeServices({ search: vi.fn(async () => result) }));

    const model = await getSearchPageModel(WORKSPACE_ID, baseInput);

    expect(model.timedOut).toBe(false);
    expect(model.result).toEqual(result);
  });
});

describe("getSearchPageModel authorization (§7.1, §8)", () => {
  it("reads no source headers, document presence or results without search permission", async () => {
    const services = fakeServices({ workspaceState: async () => ({ actions: { canSearch: false } }) });
    vi.mocked(applicationServices).mockReturnValue(services);
    expect(await notFoundDigest(getSearchPageModel(WORKSPACE_ID, baseInput))).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(services.queries.listSources).not.toHaveBeenCalled();
    expect(services.queries.hasDocumentsIncludingArchived).not.toHaveBeenCalled();
    expect(services.search.search).not.toHaveBeenCalled();
  });

  it("shows archived sidebar sources in the filter only when explicitly included", async () => {
    const services = fakeServices({});
    const source = { workspaceId: WORKSPACE_ID, ownership: "HUB_MANAGED", sourceType: "HUB", syncVersion: 1 } as const;
    vi.mocked(services.queries.listSources).mockResolvedValue([
      { ...source, id: "z", name: "Zebra", status: "ACTIVE" },
      { ...source, id: "a", name: "Archive", status: "ARCHIVED" },
    ]);
    vi.mocked(applicationServices).mockReturnValue(services);
    const input = { ...baseInput, q: "" };
    expect((await getSearchPageModel(WORKSPACE_ID, input)).sources.map(s => s.id)).toEqual(["z"]);
    expect((await getSearchPageModel(WORKSPACE_ID, { ...input, includeArchived: true })).sources.map(s => s.id)).toEqual(["a", "z"]);
  });

  it("resolves WORKSPACE_NOT_FOUND from workspaceState to a 404, not a raw throw", async () => {
    vi.mocked(applicationServices).mockReturnValue(fakeServices({
      workspaceState: vi.fn(async () => { throw new WorkspaceNotFoundError(); }),
    }));

    const digest = await notFoundDigest(getSearchPageModel(WORKSPACE_ID, baseInput));

    expect(digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("does not swallow an unrelated error from workspaceState", async () => {
    const boom = new Error("boom");
    vi.mocked(applicationServices).mockReturnValue(fakeServices({
      workspaceState: vi.fn(async () => { throw boom; }),
    }));

    await expect(getSearchPageModel(WORKSPACE_ID, baseInput)).rejects.toBe(boom);
  });

  it("still lets SearchTimeoutError reach the timeout branch rather than being caught as a 404", async () => {
    vi.mocked(applicationServices).mockReturnValue(fakeServices({
      search: vi.fn(async () => { throw new SearchTimeoutError(); }),
    }));

    const model = await getSearchPageModel(WORKSPACE_ID, baseInput);

    expect(model.timedOut).toBe(true);
  });
});

it("starts the authorized query without waiting on filter options", async () => {
  const services = fakeServices({ search: vi.fn(async () => ({ hits: [], terms: [], page: 1, hasNext: false, tooLong: false })) });
  vi.mocked(applicationServices).mockReturnValue(services);
  let release!: (sources: []) => void;
  vi.mocked(services.queries.listSources).mockReturnValue(new Promise<[]>(resolve => { release = resolve; }));
  const page = getSearchPageModel(WORKSPACE_ID, baseInput);
  try {
    await vi.waitFor(() => expect(services.search.search).toHaveBeenCalledOnce());
  } finally {
    release([]);
  }
  expect((await page).sources).toEqual([]);
});
