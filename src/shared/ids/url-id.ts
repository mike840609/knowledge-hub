import { isUuid } from "./uuid";

/** Encode the UUID's bytes (including version and variant), never a prefix of its text. */
export function urlId(id: string): string {
  if (!isUuid(id)) return id;
  const bytes = id.replaceAll("-", "").replace(/../g, pair => String.fromCharCode(parseInt(pair, 16)));
  return btoa(bytes).slice(0, 22).replaceAll("+", "-").replaceAll("/", "_");
}

/**
 * A UUID has 128 bits. The last Base64 digit holds only two, so its four low
 * bits must be zero. Reject alternate spellings, padding and non-UUIDs.
 * Uses the web APIs also available to the browser, Edge and Node.
 */
export function decodeUrlId(code: string): string | null {
  if (!/^[A-Za-z0-9_-]{21}[AQgw]$/.test(code)) return null;
  const bytes = atob(code.replaceAll("-", "+").replaceAll("_", "/") + "==");
  const hex = Array.from(bytes, byte => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return isUuid(id) ? id : null;
}
