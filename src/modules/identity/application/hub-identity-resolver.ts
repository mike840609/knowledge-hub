import { IdentityError } from "@/modules/knowledge/domain/errors";
import { IntegrityError } from "@/modules/knowledge/domain/errors";
import { uuidv7 } from "@/shared/ids/uuidv7";
import type { ExternalCompanyIdentity, LinkedAccount } from "../domain/external-company-identity";
import type { UserIdentity } from "../domain/user-identity";
import { IdentityLinkConflictError, IdentityLinkRequiredError } from "../domain/identity-errors";
import type { ExternalIdentityLinkRepository } from "../ports/external-identity-link-repository";
import type { UserRepository } from "../ports/user-repository";

export type HubIdentityRepositories = {
  users: UserRepository;
  identityLinks: ExternalIdentityLinkRepository;
};

export interface HubIdentityUnitOfWork {
  read<T>(work: (repositories: HubIdentityRepositories) => Promise<T>): Promise<T>;
  run<T>(work: (repositories: HubIdentityRepositories) => Promise<T>): Promise<T>;
}

/** How close together two requests may be and still be recorded as one sighting. */
const LAST_SEEN_RESOLUTION_MS = 10 * 60_000;

/**
 * Durable runtime identity resolution (spec §7.2). Canonical account truth
 * is `(provider, subject) -> hub_user_id`; `emp_id` is a trusted enterprise
 * attribute and never the link key. The update path syncs only name /
 * org_code / account / name_en; emp_id drift never relinks, and creation
 * inserts the UUIDv7 user plus link atomically in one transaction.
 *
 * Every company request comes through here, so one that finds nothing to
 * store is a single read. A field is written only when it differs: an UPDATE
 * that changes nothing still waits for the user's row, which any open
 * transaction holds once it has written a row naming that user. Their own
 * folder import would stop every other request they make until it committed.
 */
export class HubIdentityResolver {
  constructor(private readonly unitOfWork: HubIdentityUnitOfWork) {}

  async resolve(external: ExternalCompanyIdentity): Promise<UserIdentity> {
    assertTrustedExternalIdentity(external);
    const known = await this.unitOfWork.read((repositories) => repositories.identityLinks.findAccount(external.provider, external.subject));
    if (known && !hasNews(known, external) && seenRecently(known, new Date())) return resolved(known, external);
    // Bounded convergence loop (max 5 attempts): concurrent first-logins race
    // on the (provider, subject) / emp_id unique constraints, and a loser can
    // collide more than once when its retry re-reads before the winner
    // commits. Deadlocks/lock-waits surface as retryable apply failures
    // (code IMPORT_APPLY_RETRYABLE), not IntegrityError, so those retry too.
    // IdentityLinkRequired AND IdentityLinkConflict are both
    // transient-possible mid-race: the three reads in resolveOnce are not
    // atomic, so a loser can observe subject-miss (stale) + emp-hit +
    // link-miss (REQUIRED, link still in flight) or subject-miss (stale) +
    // emp-hit + link-hit (CONFLICT, link committed between the first and
    // third read — a real row but a stale verdict). A retry can only succeed
    // on a COMMITTED subject link row, so retrying never resolves
    // incorrectly; genuine unlinked/conflicting identities re-derive the same
    // verdict on every attempt and surface after exhaustion. Linear backoff
    // (10ms x attempt) between attempts spans the winner-commit window under
    // load; the success path never sleeps.
    let lastError: unknown;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        return await this.unitOfWork.run((repositories) => this.resolveOnce(repositories, external, new Date()));
      } catch (error) {
        if (
          error instanceof IntegrityError ||
          error instanceof IdentityLinkRequiredError ||
          error instanceof IdentityLinkConflictError ||
          isRetryableApplyFailure(error)
        ) {
          lastError = error;
          if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }

  private async resolveOnce(
    repositories: HubIdentityRepositories,
    external: ExternalCompanyIdentity,
    now: Date,
  ): Promise<UserIdentity> {
    const known = await repositories.identityLinks.findAccount(external.provider, external.subject);
    if (known) {
      const { link, user } = known;
      if (profileChanged(known, external)) await repositories.users.updateProfile(user.id, { name: external.name, org_code: external.org_code });
      if (accountChanged(known, external)) await repositories.users.updateAccount(user.id, external.account);
      if (nameEnChanged(known, external)) await repositories.users.updateNameEn(user.id, external.name_en);
      await repositories.identityLinks.touchLastSeen(link.id, now);
      return resolved(known, external);
    }

    const existingByEmp = await repositories.users.findByEmpId(external.emp_id);
    if (existingByEmp) {
      const owned = await repositories.identityLinks.findByProviderHubUser(external.provider, existingByEmp.id);
      if (owned) throw new IdentityLinkConflictError();
      throw new IdentityLinkRequiredError();
    }

    const user: UserIdentity = { id: uuidv7(), emp_id: external.emp_id, name: external.name, org_code: external.org_code };
    await repositories.users.insert(user, external.account, external.name_en);
    await repositories.identityLinks.insert({
      id: uuidv7(),
      provider: external.provider,
      subject: external.subject,
      hubUserId: user.id,
      createdAt: now,
      lastSeenAt: now,
    });
    return user;
  }
}

const profileChanged = ({ user }: LinkedAccount, external: ExternalCompanyIdentity) =>
  user.name !== external.name || user.org_code !== external.org_code;
/** A provider that sends no account, or no English name, leaves the stored one as it is. */
const accountChanged = ({ user }: LinkedAccount, external: ExternalCompanyIdentity): external is ExternalCompanyIdentity & { account: string } =>
  external.account !== null && external.account !== user.account;
const nameEnChanged = ({ user }: LinkedAccount, external: ExternalCompanyIdentity): external is ExternalCompanyIdentity & { name_en: string } =>
  external.name_en !== null && external.name_en !== user.nameEn;
const hasNews = (known: LinkedAccount, external: ExternalCompanyIdentity) =>
  profileChanged(known, external) || accountChanged(known, external) || nameEnChanged(known, external);
const seenRecently = ({ link }: LinkedAccount, now: Date) => Math.abs(now.getTime() - link.lastSeenAt.getTime()) < LAST_SEEN_RESOLUTION_MS;
/** The Hub's own employee id: a drifted claim never replaces it. */
const resolved = ({ user }: LinkedAccount, external: ExternalCompanyIdentity): UserIdentity =>
  ({ id: user.id, emp_id: user.emp_id, name: external.name, org_code: external.org_code });

function isRetryableApplyFailure(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "IMPORT_APPLY_RETRYABLE"
  );
}

function assertTrustedExternalIdentity(external: ExternalCompanyIdentity): void {
  const fields: Array<Exclude<keyof ExternalCompanyIdentity, "account" | "name_en">> = ["provider", "subject", "emp_id", "name", "org_code"];
  for (const field of fields) {
    if (typeof external[field] !== "string" || external[field].length === 0) {
      throw new IdentityError(`Trusted company identity field ${field} must be a non-empty string.`);
    }
  }
  if (
    external.account !== null &&
    (typeof external.account !== "string" || external.account.length === 0 || external.account.length > 128)
  ) {
    throw new IdentityError("Trusted company identity field account must be null or a non-empty string of at most 128 characters.");
  }
  if (
    external.name_en !== null &&
    (typeof external.name_en !== "string" || external.name_en.length === 0 || external.name_en.length > 512)
  ) {
    throw new IdentityError("Trusted company identity field name_en must be null or a non-empty string of at most 512 characters.");
  }
}
