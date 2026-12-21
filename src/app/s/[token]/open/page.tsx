import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { hubSharePath, sharedDocumentParam } from "@/lib/share-paths";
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
 * own reader, never as a Hub document: the recipient has no Workspace access to it.
 */
export default async function OpenSharedDocument({ params, searchParams }: OpenSharedProps) {
  const { token } = await params;
  const query = await searchParams;
  const requested = sharedDocumentParam(query?.d);
  // A discussion to open (a copied "link to discussion"): navigation only, carried to the Hub reader,
  // which shows it only where the reader's own read lists it. A malformed one is dropped, never an error.
  const thread = sharedDocumentParam(query?.thread) ?? undefined;
  if (requested === null) notFound();
  // Under the local identity, no password means no caller: the Hub's front door asks for it, and no
  // id of the operator's leaves in a redirect first.
  if (await withoutSitePassword(async () => (await headers()).get("authorization"))) redirect("/");
  const services = applicationServices();
  // One read judges the link, the requested document and the landing fallback together.
  let target = await sharedOpenTarget(token, requested);
  const { caller, personalWorkspace } = await services.establishTrustedCaller();
  target ??= await sharedOpenTarget(token, requested, caller.identity.id);
  if (!target) notFound();
  if (target.audience === "NAMED") {
    const search = new URLSearchParams([...(target.kind !== "DOCUMENT" && target.documentId ? [["d", target.documentId]] : []), ...(thread ? [["thread", thread]] : [])]).toString();
    redirect(`${hubSharePath(personalWorkspace.id, token)}${search ? `?${search}` : ""}`);
  }
  // An empty folder has nothing to open in the Hub; the reader lands in their own home.
  redirect(target.documentId ? await sharePlatformDestination(caller, target.documentId, personalWorkspace.id, services.queries) : `/w/${personalWorkspace.id}/home`);
}
