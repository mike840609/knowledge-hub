/** Why an image was not added, in the words its card shows, and whether trying again can help. */
export class UploadFailure extends Error {
  /** `code`: the server's, when it gave one. */
  constructor(reason: string, readonly retry: boolean, readonly code?: string) { super(reason); }
}
