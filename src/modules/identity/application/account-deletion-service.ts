import { DomainError } from "@/shared/domain/errors";
import { AuthRequiredError } from "../domain/identity-session-errors";
import type { CallerContext } from "../domain/caller-context";
import type { AccountDeletionStore } from "../ports/account-deletion-store";

/** The public action can only delete the signed-in Google user's own account. */
export class AccountDeletionService {
  constructor(private readonly store: AccountDeletionStore, private readonly googleEnabled: boolean) {}

  async eraseOwn(caller: CallerContext, input: { confirmation: string; expectedId: string }) {
    if (!this.googleEnabled || !caller.personalWorkspaceOnly) throw new AuthRequiredError();
    if (input.confirmation !== "DELETE") throw new DomainError("INVALID_REQUEST", "Type DELETE to confirm.");
    // A tab may have been left open across a sign-out and a different sign-in.
    if (input.expectedId !== caller.identity.id) {
      throw new DomainError("IDENTITY_STATE_CHANGED", "Your account changed. Reload the page before continuing.");
    }
    return this.store.erase({
      userId: caller.identity.id,
      empId: caller.identity.emp_id,
      workspaceId: caller.personalWorkspaceOnly,
      authority: "google",
    });
  }
}
