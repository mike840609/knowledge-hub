import { AuthRequiredError, AuthUnavailableError } from "@/modules/identity/domain/identity-session-errors";
import type { TrustedIdentityClaims } from "@/modules/identity/domain/trusted-identity-claims";
import type { IdentityProvider } from "@/modules/identity/ports/identity-provider";
import type { CompanySsoSessionReader } from "@/modules/identity/ports/company-sso-session-reader";
import { IdentityError } from "@/modules/knowledge/domain/errors";

export type CompanySsoProviderOptions = {
  provider: string;
};

export class CompanySsoIdentityProvider implements IdentityProvider {
  constructor(
    private readonly sessionReader: CompanySsoSessionReader,
    private readonly options: CompanySsoProviderOptions,
  ) {
    if (!options.provider) {
      throw new IdentityError("Company SSO provider name is not configured; refusing to issue claims.");
    }
  }

  async getCurrentIdentity(): Promise<never> {
    throw new IdentityError(
      "Company SSO identities must be resolved to Hub users through HubIdentityResolver; a direct Hub identity is unavailable.",
    );
  }

  async getCurrentClaims(): Promise<TrustedIdentityClaims> {
    const session = await this.sessionReader.readSession().catch((cause: unknown) => { throw new AuthUnavailableError({ cause }); });
    if (session === null) throw new AuthRequiredError();
    if (!session) throw new AuthUnavailableError({ cause: new IdentityError("Company SSO session is malformed.") });
    assertSessionField(session.subject, "subject");
    assertSessionField(session.emp_id, "emp_id");
    assertSessionField(session.account, "account");
    if (session.account.length > 128) {
      throw new AuthUnavailableError({
        cause: new IdentityError("Company SSO session field account exceeds the 128-character limit."),
      });
    }
    const nameEn = session.name_en ?? null;
    if (nameEn !== null && (typeof nameEn !== "string" || nameEn.length === 0 || nameEn.length > 512)) {
      throw new AuthUnavailableError({
        cause: new IdentityError("Company SSO session field name_en must be null or a non-empty string of at most 512 characters."),
      });
    }
    assertSessionField(session.name, "name");
    assertSessionField(session.org_code, "org_code");
    return {
      externalIdentity: {
        provider: this.options.provider,
        subject: session.subject,
        emp_id: session.emp_id,
        account: session.account,
        name_en: nameEn,
        name: session.name,
        org_code: session.org_code,
      },
      refreshedAt: new Date(),
    };
  }
}

function assertSessionField(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || value.length === 0) {
    throw new AuthUnavailableError({ cause: new IdentityError(`Company SSO session is missing required identity field: ${field}.`) });
  }
}
