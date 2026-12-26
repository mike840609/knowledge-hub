import { DomainError } from "@/shared/domain/errors";

/** The caller is not a member of the resource's Workspace. */
export class WorkspaceAccessDeniedError extends DomainError {
  constructor(message = "You do not have access to this Workspace.", code = "WORKSPACE_ACCESS_DENIED") {
    super(code, message);
    this.name = "WorkspaceAccessDeniedError";
  }
}

/** The requested Workspace does not exist or is hidden from the caller. */
export class WorkspaceNotFoundError extends DomainError {
  constructor(message = "The requested Workspace was not found.") {
    super("WORKSPACE_NOT_FOUND", message);
    this.name = "WorkspaceNotFoundError";
  }
}

export class WorkspaceLifecycleError extends DomainError {
  constructor(message: string, code = "WORKSPACE_LIFECYCLE_VIOLATION") {
    super(code, message);
    this.name = "WorkspaceLifecycleError";
  }
}
export class PersonalProvisioningUnavailableError extends DomainError {
  constructor(
    message = "Personal workspace provisioning requires migration 008 (workspaces.workspace_type / personal_owner_user_id with uq_workspaces_personal_owner).",
  ) {
    super("PERSONAL_PROVISIONING_UNAVAILABLE", message);
    this.name = "PersonalProvisioningUnavailableError";
  }
}

export class WorkspaceArchivedError extends WorkspaceLifecycleError {
  constructor(message = "This workspace is archived and read-only.") { super(message, "WORKSPACE_ARCHIVED"); }
}
