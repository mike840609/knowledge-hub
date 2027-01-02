import type { IdentityProviderKind } from "./config";
import { AuthRequiredError } from "@/modules/identity/domain/identity-session-errors";
import { callerFromPrincipal, type CallerContext } from "@/modules/identity/domain/caller-context";
import type { AuthenticatedPrincipal } from "@/modules/identity/domain/authenticated-principal";
import type { IdentityProvider } from "@/modules/identity/ports/identity-provider";
import type { UserRepository } from "@/modules/identity/ports/user-repository";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import type { HubIdentityResolver } from "@/modules/identity/application/hub-identity-resolver";
import type { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import type { Workspace } from "@/modules/workspaces/domain/workspace";

export type TrustedCallerRepositories = {
  users: UserRepository;
};

export interface TrustedCallerUnitOfWork {
  read<T>(work: (repositories: TrustedCallerRepositories) => Promise<T>): Promise<T>;
  run<T>(work: (repositories: TrustedCallerRepositories) => Promise<T>): Promise<T>;
}

export type TrustedCallerDependencies = {
  provider: IdentityProvider;
  resolver: HubIdentityResolver;
  personalWorkspaces: PersonalWorkspaceService;
  unitOfWork: TrustedCallerUnitOfWork;
  // Company SSO may name its provider "google". Dispatch on server configuration alone.
  providerKind: IdentityProviderKind;
};

export type TrustedCaller = {
  caller: CallerContext;
  principal: AuthenticatedPrincipal;
  identity: UserIdentity;
  personalWorkspace: Workspace;
};

/**
 * Shared human Web/API request bootstrap (spec §5, §7.4): server-validated
 * claims resolve to a Hub user, the Hub user is synced, My Space is ensured,
 * and only then are the principal and caller built. The persisted identity
 * is always the resolver output (or the server-configured Local identity in
 * dev); raw SSO claim fields never reach upsertIdentity, and the browser
 * supplies no identity input at all.
 */
export async function establishTrustedCaller(dependencies: TrustedCallerDependencies): Promise<TrustedCaller> {
  const claims = dependencies.providerKind === "company-sso" ? await dependencies.provider.getCurrentClaims() : null;
  const resolved = claims
    ? await dependencies.resolver.resolve(claims.externalIdentity)
    : await dependencies.provider.getCurrentIdentity();
  // Check the resolved Hub row on every request. Both id and emp_id are
  // unique. An exact match already satisfies the upsert, without a second
  // index lookup or a transaction. Keep all conflict checks on any change.
  const stored = await dependencies.unitOfWork.read(r => r.users.findById(resolved.id));
  if (dependencies.providerKind === "google") {
    // The account could disappear even between token validation and this read.
    // Never provision it from an old JWT or overwrite a newer Google profile.
    if (!stored || stored.id !== resolved.id || stored.emp_id !== resolved.emp_id) throw new AuthRequiredError();
  } else if (!stored || stored.id !== resolved.id || stored.emp_id !== resolved.emp_id ||
      stored.name !== resolved.name || stored.org_code !== resolved.org_code) {
    await dependencies.unitOfWork.run(r => r.users.upsertIdentity(resolved));
  }
  const identity = dependencies.providerKind === "google" && stored ? stored : resolved;
  const { workspace: personalWorkspace } = await dependencies.personalWorkspaces.ensurePersonalWorkspace(identity.id);
  const principal: AuthenticatedPrincipal = {
    identity,
    refreshedAt: claims?.refreshedAt ?? new Date(),
  };
  // We read an exact match or committed the upsert. Services can skip their own identity sync.
  return { caller: { ...callerFromPrincipal(principal), identitySynced: true }, principal, identity, personalWorkspace };
}
