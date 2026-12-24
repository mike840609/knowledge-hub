/**
 * Meta for a change the person made that undo must not bring back (taking back the lone "/" a list `+` wrote).
 * `addToHistory: false` alone reads as "not an edit" and is never saved; with this, `editor-core.ts` reports it as
 * an edit and it is saved. Its own file so `slash-commands.ts` can mark one without importing the editor core,
 * which imports it through the paste and gutter modules.
 */
export const UNRECORDED_EDIT = "khUnrecordedEdit";
