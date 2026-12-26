/** Independent reference encoding for navigation assertions. API responses use the full UUID. */
export function urlCode(id: string) {
  return Buffer.from(id.replaceAll("-", ""), "hex").toString("base64url");
}

export function compactSharePath(apiPath: string) {
  return `/s/${urlCode(apiPath.slice(3))}`;
}

/** Inspect the UUID carried in a link rendered by the browser before calling an API directly. */
export function idFromUrlCode(code: string) {
  const hex = Buffer.from(code, "base64url").toString("hex");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
