import type { ExternalCompanyIdentity } from "./external-company-identity";

export type TrustedIdentityClaims = {
  externalIdentity: ExternalCompanyIdentity;
  refreshedAt: Date;
};
