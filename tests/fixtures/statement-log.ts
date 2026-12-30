import type { Pool, PoolConnection } from "mariadb";

/**
 * The same pool, writing down every round trip its connections make: each statement, and BEGIN and COMMIT, which are
 * one each too, and how many rows each SELECT brought back. For tests that hold a read to a number of statements or a
 * write to the rows it needs; what a statement answers is not changed.
 */
export function logStatements(pool: Pool): { pool: Pool; statements: string[]; rows: Array<{ statement: string; count: number }> } {
  const statements: string[] = [];
  const rows: Array<{ statement: string; count: number }> = [];
  const wrap = <T extends object>(target: T, answer: (name: string | symbol, call: (...args: unknown[]) => unknown) => ((...args: unknown[]) => unknown) | undefined): T =>
    new Proxy(target, {
      get(object, name) {
        const value: unknown = Reflect.get(object, name, object);
        if (typeof value !== "function") return value;
        const call = (...args: unknown[]) => value.apply(object, args);
        return answer(name, call) ?? call;
      },
    });
  const query = (call: (...args: unknown[]) => unknown) => async (...args: unknown[]) => {
    const statement = String(args[0]).replace(/\s+/g, " ").trim();
    statements.push(statement);
    const answer = await call(...args);
    if (Array.isArray(answer)) rows.push({ statement, count: answer.length });
    return answer;
  };
  const logged = wrap(pool, (name, call) => {
    if (name === "query") return query(call);
    if (name !== "getConnection") return undefined;
    return async () => wrap(await (call() as Promise<PoolConnection>), (method, send) => {
      if (method === "query") return query(send);
      if (method !== "beginTransaction" && method !== "commit" && method !== "rollback") return undefined;
      return (...args) => { statements.push(method === "beginTransaction" ? "BEGIN" : method.toUpperCase()); return send(...args); };
    });
  });
  return { pool: logged, statements, rows };
}
