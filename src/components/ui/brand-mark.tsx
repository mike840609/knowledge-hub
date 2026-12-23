/**
 * The product's mark, drawn in the page so that it takes the page's own text colour. The same drawing as the browser
 * tab's `src/app/icon.svg`, which as an image follows the system's light or dark and not the theme chosen here.
 */
export function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" width={20} height={20} aria-hidden="true" focusable="false" className="shrink-0 text-kh-text">
      <path d="M15 17.5 6.75 8.5M15 17.5l10.25-7.75M15 17.5l9 8" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" />
      <circle cx="15" cy="17.5" r="6.25" fill="currentColor" />
      <circle cx="6.75" cy="8.5" r="3.75" fill="currentColor" />
      <circle cx="25.25" cy="9.75" r="2.75" fill="currentColor" />
      <circle cx="24" cy="25.5" r="3.25" fill="currentColor" />
    </svg>
  );
}
