import { identityProviderKind } from "@/server/config";
import { logUnexpectedError } from "@/server/log-unexpected-error";
import { assertReviewOrigin } from "@/server/review-origin";
import { workspaceHttp } from "@/server/workspace-http";
import { DomainError } from "@/shared/domain/errors";
import { isUuid } from "@/shared/ids/uuid";

export const dynamic = "force-dynamic";

function invalid(): never {
  throw new DomainError("INVALID_REQUEST", "Confirm account deletion from your Account menu.");
}

async function confirmationOf(request: Request): Promise<string> {
  if (new URL(request.url).search || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") invalid();
  // The only input is one short phrase. Reject selectors, extra fields and unbounded bodies.
  const reader = request.body?.getReader();
  if (!reader) invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > 512) {
      await reader.cancel();
      invalid();
    }
    chunks.push(value);
  }
  let input: unknown;
  try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { invalid(); }
  if (!input || typeof input !== "object" || Object.keys(input).length !== 1 ||
      !("confirmation" in input) || typeof input.confirmation !== "string") invalid();
  return input.confirmation;
}

export async function DELETE(request: Request): Promise<Response> {
  if (identityProviderKind() !== "google") return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return workspaceHttp(async (services, caller) => {
    assertReviewOrigin(request);
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") throw new DomainError("REVIEW_ORIGIN_DENIED", "A same-origin request is required.");
    const match = request.headers.get("if-match")?.match(/^"([^"]+)"$/);
    if (!match || !isUuid(match[1])) invalid();
    const removed = await services.accountDeletion.eraseOwn(caller, { expectedId: match[1], confirmation: await confirmationOf(request) });
    // All sessions are already unusable. Expiring this cookie is best-effort after the commit.
    try {
      const { signOut } = await import("@/auth");
      await signOut({ redirect: false });
    } catch (error) {
      logUnexpectedError("Could not expire the deleted account's cookie.", error);
    }
    return removed;
  });
}
