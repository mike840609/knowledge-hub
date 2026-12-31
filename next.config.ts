import type { NextConfig } from "next";

/**
 * JSON answers that grow with the library, a discussion or a document.
 *
 * `next start` compresses an answer only if its type is a string, and a route handler's own type
 * reaches the response as a list (`appendHeader`, next/dist/server/base-http/node.js), so no JSON
 * answer was compressed. Named here first, the type is a string, and the handler, finding it
 * there, leaves it. Vercel's CDN compresses JSON by itself; this is for a server of one's own.
 *
 * Name single routes that answer with nothing but JSON, never a pattern: a route that answers
 * with anything else, as the ZIP export does, would send two types.
 */
const LARGE_JSON_ROUTES = [
  "/api/workspaces/:workspaceId/sources/:sourceId/tree",
  "/api/workspaces/:workspaceId/link-targets",
  "/api/workspaces/:workspaceId/personal",
  "/api/review-notifications/inbox",
  "/api/documents/:documentId/review-threads",
  "/api/share-review/threads/query",
  "/api/documents/:documentId/peek",
  "/api/agent/documents",
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The full Next.js server can block the first request after reporting
  // readiness while it loads every page and API route. Load each on first
  // use instead. Next.js 15.5 minimal mode already skips this preload.
  experimental: { preloadEntriesOnStart: false },
  webpack(config, { isServer }) {
    // Webpack shares Markdown chunks across the page and the analysis worker.
    // The browser export creates a DOM element at module scope. Use the same
    // table-based decoder that this package exports for workers and Node.
    if (!isServer) config.resolve.alias["decode-named-character-reference$"] = require.resolve("decode-named-character-reference");
    return config;
  },
  ...(process.env.KM_DOCKER_BUILD === "1" ? { output: "standalone" as const } : {}),
  // Only bundled guide screenshots use next/image. A cached copy of a note
  // image would outlive its workspace authorization or share grant.
  images: { localPatterns: [{ pathname: "/_next/static/media/**" }] },
  // Keep the running dev server's chunks separate from `next build` output.
  // A production build can otherwise replace .next while dev still serves it.
  // KM_NEXT_DIST_DIR lets a second dev server run beside the first without sharing its output
  // (`make dev-reviewer`, docs/development/two-person-demo.md).
  distDir: process.env.KM_NEXT_DIST_DIR ?? (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),
  // Issue #20 second layer: even if a remote image URL ever reaches markup,
  // the browser must refuse to load it. `img-src 'self' blob:` allows only
  // same-origin / relative images, and the diagrams the page itself draws (data: intentionally not allowed).
  // `media-src 'none'`: nothing here plays audio or video, so none is fetched (reader-mermaid spec).
  //
  // A page gets its policy from `src/middleware.ts`, which sets this header again
  // with a nonce for scripts and replaces what is set here. These values are what
  // a path the middleware does not match is left with: API answers and static files.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Content-Security-Policy", value: "img-src 'self' blob:; media-src 'none'" }],
      },
      // Both public and signed-in readers carry a grant in the address.
      // Keep it out of Referer, caches, search results and frames.
      ...["/s/:path*", "/shares/:token", "/w/:workspaceId/shares/:token"].map(source => ({
        // Next.js keeps only the LAST matching header per key, so this CSP
        // repeats the global img-src and media-src directives; setting
        // frame-ancestors alone would silently drop the Issue #20 image lockdown
        // on the one page that needs no sign-in.
        source,
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Content-Security-Policy", value: "img-src 'self' blob:; media-src 'none'; frame-ancestors 'none'" },
        ],
      })),
      ...LARGE_JSON_ROUTES.map(source => ({ source, headers: [{ key: "Content-Type", value: "application/json" }] })),
    ];
  },
};

export default nextConfig;
