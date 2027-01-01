import { expect, it } from "vitest";
import { KEPT_TEXT, MariaDbUnusedImageRepository } from "@/infrastructure/database/mariadb/repositories/unused-images";

const ids = ["0199f000-0000-7000-8000-000000000011", "0199f000-0000-7000-8000-000000000012"];
const places = KEPT_TEXT.flatMap(({ columns }) => columns).length;

/** What MariaDB answers to each statement in turn, and then nothing. What it really finds is tested against the database. */
function search(...answers: (Record<string, unknown>[] | { errno: number })[]) {
  const statements: { sql: string; parameters: unknown[] }[] = [];
  const connection = {
    query: async (sql: string, parameters: unknown[]) => {
      statements.push({ sql, parameters });
      const answer = answers.shift() ?? [];
      if (!Array.isArray(answer)) throw Object.assign(new Error("SQL"), answer);
      return answer;
    },
  };
  return { statements, mentioned: (seconds: number) => new MariaDbUnusedImageRepository(connection as never).mentioned(ids, seconds) };
}

it("limits each statement to the time that is left", async () => {
  const { statements, mentioned } = search();
  expect(await mentioned(10)).toEqual(new Set());
  expect(statements).toHaveLength(places);
  const limits = statements.map(({ sql }) => Number(/^SET STATEMENT max_statement_time=(\d+\.\d{3}) FOR\s+SELECT/.exec(sql)?.[1]));
  for (const limit of limits) expect(limit).toBeGreaterThan(9);
  for (const limit of limits) expect(limit).toBeLessThanOrEqual(10);
});

it("does not take a search that was cut off for one that found nothing", async () => {
  await expect(search({ errno: 1969 }).mentioned(10)).rejects.toMatchObject({ code: "IMAGE_CHECK_TIMEOUT" });
  await expect(search([], { errno: 1969 }).mentioned(10)).rejects.toMatchObject({ code: "IMAGE_CHECK_TIMEOUT" });
  await expect(search({ errno: 1205 }).mentioned(10)).rejects.toMatchObject({ errno: 1205 });
  for (const seconds of [0, 0.0009, -5, Number.NaN]) {
    const { statements, mentioned } = search();
    await expect(mentioned(seconds)).rejects.toMatchObject({ code: "IMAGE_CHECK_TIMEOUT" });
    expect(statements).toHaveLength(0);
  }
});

it("takes all of the images for mentioned where a text could not be searched", async () => {
  // A match that fails inside MariaDB is NULL and only warns.
  expect(await search([{ id: "a", found: null }]).mentioned(10)).toEqual(new Set(ids));
  expect(await search([], [{ id: "a", found: "" }]).mentioned(10)).toEqual(new Set(ids));
});

it("searches the text that held one image again for the others", async () => {
  const { statements, mentioned } = search([{ id: "first", found: ids[1] }]);
  expect(await mentioned(10)).toEqual(new Set([ids[1]]));
  const pattern = `(?i)(?:${ids[0]})`;
  expect(statements[1].parameters).toEqual([pattern, pattern, "first"]);
  expect(statements[1].sql).toContain("id >= ?");
});
