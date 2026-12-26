import { phase3PersonaNames } from "./phase3-identities";

/** A second server on the same database emitting compact private URLs. */
export function compactOrigin(): string {
  return `http://127.0.0.1:${Number(process.env.KM_E2E_PORT ?? "3101") + 2 + phase3PersonaNames.length}`;
}
