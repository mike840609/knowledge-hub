/** Stands in the editor's text where an image on its way will go (image upload design). The words of its card are not the document's. */
export const UPLOAD_SLOT = "kh-upload-slot";

/**
 * What the reader and the editor render that is not the document's visible text: screen-reader-only labels,
 * hidden decorations, images, footnote markers, HTML comments and, in the editor, the hidden marker a callout
 * opens with and the cards of images on their way. Its own module so the ⌘K preview can use it without importing the review-selection code.
 */
export const NOT_TEXT = `.sr-only,[aria-hidden="true"],[role="img"],[data-footnote-ref],sup[data-type="footnote_reference"],span[data-type="html"][data-value^="<!--"][data-value$="-->"],.kh-callout-marker,.${UPLOAD_SLOT}`;
