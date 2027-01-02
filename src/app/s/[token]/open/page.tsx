import { redirectExpiredSession } from "@/server/private-page";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isSharedReturn } from "@/lib/auth-paths";
import { hubSharePath, sharedDocumentParam, sharedPagePath, sharedSignInTarget, sharedThreadParam, shareTokenParam } from "@/lib/share-paths";
import { applicationServices } from "@/server/composition";
import { withoutSitePassword } from "@/server/local-site-password";
import { sharedOpenTarget } from "@/server/share-read";
import { sharePlatformDestination } from "@/server/share-platform-destination";

export const dynamic = "force-dynamic";

type OpenSharedProps = { params: Promise<{ token: string }>; searchParams?: Promise<{ d?: string | string[]; thread?: string | string[] }> };

/**
 * Identity is resolved only after an explicit click; the public reader stays caller-less. A folder
 * page passes the document being read as `?d=`: opened when it is still reachable through the link,
 * else the landing document (folder share spec §4). A document link takes no `?d=` at all.
 *
 * A LINK is judged before sign-in, as before. A NAMED link refuses a caller-less judgement, so the
 * route then signs the reader in and judges again with them (named-recipient share spec); a dead
 * link therefore asks a signed-out reader to sign in before its 404. A NAMED share opens in the Hub's
 * own reader, never as a Hub document: the recipient has no Workspace access to it. A LINK opens the
 * document itself for whoever may read it there, and that same reader for everyone else, who would
 * otherwise lose what they were reading (`2026-12-27-ui-review-fixes-design.md` §5).
 */
export default async function OpenSharedDocument({ params, searchParams }: OpenSharedProps) {
  const token = shareTokenParam((await params).token);
  const query = await searchParams;
  const requested = sharedDocumentParam(query?.d);
  // A discussion to open (a copied "link to discussion"): navigation only, carried to the Hub reader,
  // which shows it only where the reader's own read lists it. A malformed one is dropped, never an error.
  const thread = sharedThreadParam(query?.thread);
  if (requested === null) notFound();
  // Under the local identity, no password means no caller: the Hub's front door asks for it and comes
  // back here, as a Google sign-in does. The address carries only what the visitor sent, no id of the operator's.
  if (await withoutSitePassword(async () => (await headers()).get("authorization"))) {
    const here = sharedSignInTarget(`${sharedPagePath(token)}/open`, requested, thread);
    redirect(isSharedReturn(here) ? `/?returnTo=${encodeURIComponent(here)}` : "/");
  }
  const services = applicationServices();
  // One read judges the link, the requested document and the landing fallback together.
  let target = await sharedOpenTarget(token, requested);
  const { caller, personalWorkspace } = await services.establishTrustedCaller().catch(redirectExpiredSession);
  target ??= await sharedOpenTarget(token, requested, caller.identity.id);
  if (!target) notFound();
  // The discussion belongs to the document it was read on; the landing document that stands in for one no longer reachable has it not.
  const discussion = requested && requested !== target.documentId ? undefined : thread;
  // The link's address in the Hub judges the link again and grants nothing more; an empty folder says there that it is empty.
  const reader = sharedSignInTarget(hubSharePath(personalWorkspace.id, token), target.kind === "DOCUMENT" ? undefined : target.documentId ?? undefined, discussion);
  if (target.audience === "NAMED" || !target.documentId) redirect(reader);
  redirect(await sharePlatformDestination(caller, target.documentId, reader, services.queries, discussion));
}
