// `Symbol.for`, not a WeakMap: Next can load this module more than once in a process, and a repository
// built by one copy may throw to a route holding another.
const ORIGIN = Symbol.for("knowledge-hub.error-origin");

/**
 * Remembers what `wrapper` stands for. Not `cause`: whoever prints an error prints its cause in full, and
 * a driver's error holds the statement and its values. A non-enumerable symbol is not printed.
 */
export function rememberOrigin<T extends Error>(wrapper: T, origin: unknown): T {
  Object.defineProperty(wrapper, ORIGIN, { value: origin, enumerable: false });
  return wrapper;
}

export function originOf(error: Error): unknown {
  return (error as { [ORIGIN]?: unknown })[ORIGIN];
}
