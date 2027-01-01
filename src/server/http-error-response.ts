import { DomainError } from "@/shared/domain/errors";
import type { SourceImportError } from "@/modules/sources/domain/import-errors";
import { logUnexpectedError } from "@/server/log-unexpected-error";

export type ImportHttpErrorBody = { error: { code: string; message: string; details?: Record<string, unknown> } };
export type ImportHttpError = { status: number; body: ImportHttpErrorBody };

/**
 * Import HTTP error mapping. Missing or otherwise undiscoverable resources use
 * non-enumerating 404 semantics. A discoverable import snapshot denial is
 * explicit 403 because the caller has already been proven to know the snapshot
 * exists. Version/stale/retryable conflicts are 409. Every other domain error
 * is a 400 that preserves its machine-readable code. Anything else is a 500
 * INTERNAL_ERROR with no internal detail.
 *
 * HIDDEN_NOT_FOUND is used by toImportErrorResponse() and covers only
 * import-domain resources. WORKSPACE_HIDDEN_NOT_FOUND extends it with
 * Knowledge-domain resources for toWorkspaceErrorResponse().
 */
const HIDDEN_NOT_FOUND = new Set([
  "IMPORT_SNAPSHOT_NOT_FOUND",
  "IMPORT_SOURCE_NOT_FOUND",
  "WORKSPACE_ACCESS_DENIED",
  "WORKSPACE_NOT_FOUND",
]);

const WORKSPACE_HIDDEN_NOT_FOUND = new Set([
  ...HIDDEN_NOT_FOUND,
  "TREE_NODE_NOT_FOUND",
  "REVISION_NOT_FOUND",
  "DOCUMENT_NOT_FOUND",
  "ASSET_NOT_FOUND",
  "SOURCE_NOT_FOUND",
  "SHARE_LINK_NOT_FOUND",
  "SAVED_SHARE_NOT_FOUND",
  // A tree node is found by its own ID, so "no such node" must not be told apart from "not yours".
  "TREE_NODE_NOT_FOUND",
]);

const ACCESS_DENIED = new Set([
  "IMPORT_SNAPSHOT_ACCESS_DENIED",
]);

const CONFLICT = new Set([
  "WORKSPACE_ARCHIVED",
  "SOURCE_VERSION_CONFLICT",
  "IDENTITY_STATE_CHANGED",
  "IMPORT_SNAPSHOT_STALE",
  "IMPORT_APPLY_RETRYABLE",
  "UPLOAD_ENTRY_CONFLICT",
]);

export function toImportErrorResponse(error: unknown): ImportHttpError {
  if (error instanceof DomainError) {
    if (HIDDEN_NOT_FOUND.has(error.code)) {
      return { status: 404, body: { error: { code: "NOT_FOUND", message: "The requested resource was not found." } } };
    }
    if (ACCESS_DENIED.has(error.code)) {
      return { status: 403, body: { error: { code: "ACCESS_DENIED", message: "You do not have access to the requested resource." } } };
    }
    if (error.code === "WORKSPACE_BUSY" || error.code === "DATABASE_BUSY") {
      return { status: 503, body: { error: { code: error.code, message: error.message } } };
    }
    if (CONFLICT.has(error.code)) {
      const details = (error as SourceImportError).details;
      return {
        status: 409,
        body: { error: { code: error.code, message: error.message, ...(details !== undefined ? { details } : {}) } },
      };
    }
    {
      const details = (error as SourceImportError).details;
      return {
        status: 400,
        body: { error: { code: error.code, message: error.message, ...(details !== undefined ? { details } : {}) } },
      };
    }
  }
  logUnexpectedError("Import request failed.", error);
  return { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } } };
}

export type ApiErrorBody = { error: { code: string; message: string; field?: string } };
export function toWorkspaceErrorResponse(error: unknown): { status: number; body: ApiErrorBody } {
  if (error instanceof DomainError) {
    if (error.code === "IMAGE_TOO_LARGE" || error.code === "INVALID_IMAGE") {
      return { status: error.code === "IMAGE_TOO_LARGE" ? 413 : 415, body: { error: { code: error.code, message: error.message } } };
    }
    if (["AUTH_REQUIRED", "AUTH_UNAVAILABLE", "REVIEW_ORIGIN_DENIED", "REVIEW_RATE_LIMIT", "FEEDBACK_RATE_LIMITED", "REVIEW_WRITES_DISABLED"].includes(error.code)) {
      const status = error.code === "AUTH_REQUIRED" ? 401 : error.code === "AUTH_UNAVAILABLE" ? 503 : ["REVIEW_RATE_LIMIT", "FEEDBACK_RATE_LIMITED"].includes(error.code) ? 429 : 403;
      return { status, body: { error: { code: error.code, message: error.message } } };
    }
    if (["IDEMPOTENCY_KEY_REUSED", "CAPACITY_EXCEEDED", "REVIEW_CONFLICT", "STALE_DOCUMENT_REVISION", "REVIEW_THREAD_CLOSED"].includes(error.code)) return { status: 409, body: { error: { code: error.code, message: error.message } } };
    if (error.code === "REVIEW_NOT_FOUND") return { status: 404, body: { error: { code: "NOT_FOUND", message: "The requested resource was not found." } } };
    if (WORKSPACE_HIDDEN_NOT_FOUND.has(error.code)) return { status: 404, body: { error: { code: "NOT_FOUND", message: "The requested resource was not found." } } };
    if (error.code === "WORKSPACE_BUSY" || error.code === "DATABASE_BUSY") return { status: 503, body: { error: { code: error.code, message: error.message } } };
    if (error.code === "IMAGE_CHECK_TIMEOUT") return { status: 503, body: { error: { code: error.code, message: error.message } } };
    // Not a 5xx: the same write would fail again, so the editor and drafts must not retry it.
    if (error.code === "CONTENT_TOO_LARGE") return { status: 413, body: { error: { code: error.code, message: error.message } } };
    const status = ["WORKSPACE_ARCHIVED", "WORKSPACE_LIFECYCLE_VIOLATION",
         "PERSONAL_ITEM_CONFLICT", "REVISION_CONFLICT", "SOURCE_MANAGED_READ_ONLY", "SOURCE_ARCHIVED", "DOCUMENT_ARCHIVED", "DOCUMENT_LOCKED",
         "SHARE_LINK_NOT_PERSONAL", "SHARE_LINK_LIMIT_REACHED", "SHARE_ACCESS_CHANGED", "IMAGE_SOURCE_CHANGED",
         // The tree and folder commands: each is a state the reader can act on, so none is a 500.
         "FOLDER_NOT_EMPTY", "TREE_CYCLE", "INVALID_PARENT", "CROSS_SOURCE_MOVE", "HUB_MANAGED_OPERATION_REQUIRED"].includes(error.code) ? 409
      : ["INVALID_REQUEST", "DRAFT_TOO_LARGE",
         "INVALID_TITLE", "INVALID_METADATA", "VALIDATION_ERROR", "INVALID_PARENT", "CROSS_SOURCE_MOVE", "TREE_CYCLE", "FOLDER_NOT_EMPTY", "HUB_MANAGED_OPERATION_REQUIRED",
         "INVALID_SHARE_LINK_EXPIRY", "INVALID_SHARE_LINK_LABEL"].includes(error.code) ? 400 : 500;
    if (status !== 500) return { status, body: { error: { code: error.code, message: error.message, ...(error.code === "INVALID_WORKSPACE_NAME" ? { field: "name" } : {}) } } };
  }
  logUnexpectedError("API request failed.", error);
  return { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } } };
}
