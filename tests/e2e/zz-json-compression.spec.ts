import { expect, test } from "./fixtures/test";

const workspace = "0199f110-0000-7000-8000-000000000001";
const source = "0199f110-0000-7000-8000-000000000101";

test("large JSON answers are compressed, as pages are", async ({ request }) => {
  for (const path of [`/api/workspaces/${workspace}/sources/${source}/tree`, `/api/workspaces/${workspace}/link-targets`]) {
    const response = await request.get(path, { headers: { "accept-encoding": "gzip" } });
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-encoding"], path).toBe("gzip");
    // One type, once: the header the config names is the one the handler then sets.
    expect(response.headersArray().filter((header) => header.name.toLowerCase() === "content-type").map((header) => header.value), path).toEqual(["application/json"]);
    expect(await response.json(), path).toBeTruthy();
  }
});

test("an export keeps its own type", async ({ request }) => {
  const response = await request.get(`/api/workspaces/${workspace}/export`);
  expect(response.status()).toBe(200);
  expect(response.headersArray().filter((header) => header.name.toLowerCase() === "content-type").map((header) => header.value)).toEqual(["application/zip"]);
});
