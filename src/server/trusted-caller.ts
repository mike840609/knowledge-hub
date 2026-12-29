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
  /**
   * True when the selected provider already returns a resolved Hub identity
   * (local, Google). Company SSO returns external claims that must go through
   * the resolver. This is keyed on the configured provider kind, never on a
   * claim string: `KM_COMPANY_SSO_PROVIDER` is deployer-configurable and can
   * legitimately be "google" for a Google Workspace deployment.
   */
  usesDirectIdentity: boolean;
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
  const claims = await dependencies.provider.getCurrentClaims();
  const identity = dependencies.usesDirectIdentity
    ? await dependencies.provider.getCurrentIdentity()
    : await dependencies.resolver.resolve(claims.externalIdentity);
  // Check the resolved Hub row on every request. Both id and emp_id are
  // unique. An exact match already satisfies the upsert, without a second
  // index lookup or a transaction. Keep all conflict checks on any change.
  const stored = await dependencies.unitOfWork.read(r => r.users.findById(identity.id));
  if (!stored || stored.id !== identity.id || stored.emp_id !== identity.emp_id ||
      stored.name !== identity.name || stored.org_code !== identity.org_code) {
    await dependencies.unitOfWork.run(r => r.users.upsertIdentity(identity));
  }
  const { workspace: personalWorkspace } = await dependencies.personalWorkspaces.ensurePersonalWorkspace(identity.id);
  const principal: AuthenticatedPrincipal = {
    identity,
    refreshedAt: claims.refreshedAt,
  };
  // We read an exact match or committed the upsert. Services can skip their own identity sync.
  return { caller: { ...callerFromPrincipal(principal), identitySynced: true }, principal, identity, personalWorkspace };
}
