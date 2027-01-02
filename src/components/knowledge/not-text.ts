/**
 * Parts of the rendered DOM outside the canonical passage text, including screen-reader-only labels,
 * hidden decorations, images and their captions, footnote markers, HTML comments and, in the editor, the hidden marker a callout
 * opens with. Its own module so the ⌘K preview can use it without importing the review-selection code.
 */
export const NOT_TEXT = '.sr-only,[aria-hidden="true"],[role="img"],[data-kh-caption-text],[data-footnote-ref],sup[data-type="footnote_reference"],span[data-type="html"][data-value^="<!--"][data-value$="-->"],.kh-callout-marker';
