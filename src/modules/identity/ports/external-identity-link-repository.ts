import type { ExternalIdentityLink, LinkedAccount } from "../domain/external-company-identity";

export interface ExternalIdentityLinkRepository {
  /** The link and its Hub user in one read; null when nobody is linked by this subject. */
  findAccount(provider: string, subject: string): Promise<LinkedAccount | null>;
  findByProviderHubUser(provider: string, hubUserId: string): Promise<ExternalIdentityLink | null>;
  insert(link: ExternalIdentityLink): Promise<void>;
  touchLastSeen(id: string, lastSeenAt: Date): Promise<void>;
}
