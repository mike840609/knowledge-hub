const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whether a browser is sending this API write for another site
 * (`2026-12-26-cross-site-write-guard-design.md`).
 *
 * A form on any page can post here without a preflight, and the browser adds the site password it has
 * cached; under the local identity it needs no credential at all. Only browsers are judged: a request
 * with neither header is a script or a server, which nobody else's page can make act for a reader.
 */
export function isCrossSiteWrite(request: Request, pathname: string, publicOrigin = process.env.KM_PUBLIC_ORIGIN): boolean {
  if (SAFE_METHODS.has(request.method) || !pathname.startsWith("/api/")) return false;
  // Auth.js checks its own CSRF token.
  if (pathname.startsWith("/api/auth/")) return false;

  // The browser's own verdict, which no page can set. It is not sent to a plain-http address other than localhost.
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";

  const origin = request.headers.get("origin");
  if (!origin) return false;
  const from = parse(origin);
  // An opaque origin ("null": a sandboxed frame, a data: page) is nobody's own page.
  if (!from) return true;
  if (from.origin === parse(publicOrigin?.trim())?.origin) return false;
  // Hosts, not origins: behind a proxy that ends TLS this server sees http. A cross-site form can set neither header.
  // Read with the page's scheme, so a proxy's `km.lan:80` is `km.lan`; chained proxies list several.
  return ![request.headers.get("host"), ...(request.headers.get("x-forwarded-host") ?? "").split(",")]
    .some((host) => host?.trim() && parse(`${from.protocol}//${host.trim()}`)?.host === from.host);
}

/** The URL of an http(s) origin, or null: any other scheme has the opaque origin "null", which must equal nothing. */
function parse(value: string | undefined): URL | null {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}
