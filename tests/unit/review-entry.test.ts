import { describe, expect, it } from "vitest";
import { reviewEntryOffered } from "@/components/knowledge/review-entry";

/**
 * The header's discussion control must exist before the review threads request returns: the
 * owner can start a comment as soon as the editor is ready, and a control that arrives a second
 * later shifts Details and the overflow one slot sideways.
 */
describe("the header's discussion entry", () => {
  it("is offered while the owner can start a comment, before any thread has loaded", () => {
    expect(reviewEntryOffered({ canStartComment: true, canStartDiscussion: false, count: 0, open: false, unread: 0 })).toBe(true);
  });

  it("is offered for threads, an open panel, or unread share comments", () => {
    expect(reviewEntryOffered({ canStartComment: false, canStartDiscussion: false, count: 2, open: false, unread: 0 })).toBe(true);
    expect(reviewEntryOffered({ canStartComment: false, canStartDiscussion: false, count: 0, open: true, unread: 0 })).toBe(true);
    expect(reviewEntryOffered({ canStartComment: false, canStartDiscussion: false, count: 0, open: false, unread: 1 })).toBe(true);
  });

  it("is not offered when the reader cannot comment and nothing is there", () => {
    expect(reviewEntryOffered({ canStartComment: false, canStartDiscussion: false, count: 0, open: false, unread: 0 })).toBe(false);
  });
});
