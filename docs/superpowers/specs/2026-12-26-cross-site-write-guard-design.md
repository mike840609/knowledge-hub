# Cross-site write guard

## Problem

The review, saved-share, task-export and feedback routes refuse a write from another origin. The rest
of `/api/*` did not: `2026-10-09-shared-personal-document-inline-review-design.md` left that to "a
separate security-hardening task", which this is.

Routes read JSON without looking at `Content-Type`, so a plain HTML form on any page can post
`text/plain` to them with no preflight. The answer stays unreadable to that page, but the write
happens. What the browser adds by itself depends on the identity provider:

- **local, no site password:** nothing is needed. Any page the operator opens can write to
  `127.0.0.1:3000`.
- **local with `KM_SITE_PASSWORD`:** the browser sends the Basic credential it has cached.
- **Google:** the session cookie is `SameSite=Lax`, which already keeps it off such a post.
- **company SSO:** depends on the Gateway's cookie, which the Hub does not control.

## Decision

One check in `src/middleware.ts`, before every gate, for each `/api/*` request that is not `GET`,
`HEAD` or `OPTIONS` (`src/lib/cross-site-write.ts`). A refusal is `403 CROSS_SITE_REQUEST`.

1. `Sec-Fetch-Site`, when present, decides: `same-origin` and `none` pass. No page can set it.
2. Otherwise `Origin`, when present, must be `KM_PUBLIC_ORIGIN` or have the host of `Host` or
   `X-Forwarded-Host` (a default port ignored, any entry of a list). Browsers leave `Sec-Fetch-Site`
   out on plain http to a network name, and old ones (Safari before 16.4) always do.
3. With neither, the request passes: browsers send `Origin` with every cross-origin write, so this is
   the CLI, a script or a server, and no other page can make those act for a reader.

`X-Forwarded-Host` is trusted here, unlike in `assertReviewOrigin`, because the only party being kept
out is another site's page, which cannot set it without a preflight.

`/api/auth/*` is left to Auth.js, which has its own CSRF token.

## Not changed

- The routes that call `assertReviewOrigin` keep it: it is stricter (a missing `Origin` is refused).
- No deployment needs a new setting, except one behind a gateway that rewrites `Host`, sends no
  `X-Forwarded-Host` and has no `KM_PUBLIC_ORIGIN`: where the browser sends no `Sec-Fetch-Site`, its
  writes are now refused. `KM_PUBLIC_ORIGIN` fixes it, as discussions there already required.
- DNS rebinding is not covered: such a page is same-origin to the browser.
