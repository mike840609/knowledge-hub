/**
 * How rendered Markdown is typeset. The reader (`MarkdownRenderer`) and the
 * composer's rendered editor both put these on the element that holds the
 * content, so they cannot drift apart. Composer spec §11.4.
 *
 * Running text (16/26, blocks 8px apart, list items 4px) is held to the measure while tables and code keep the whole column, and the
 * headings step 30 / 24 / 20 / 17 / 16, all semibold and none smaller than the text under it, with more room above a
 * heading than below it (reader typography spec, 2026-12-10, §1–3 and its paragraph spacing amendment). A toggle heading's summary in globals.css takes the
 * same sizes (tests/unit/markdown-prose.test.ts reads both).
 * A to-do's native box hangs in the gutter like the editor's drawn one (`li.task-list-item` is styled in globals.css; the
 * input is here because Tailwind drops a component rule whose only class is one no source names).
 * Inline code's chip is for inline code only: on a block's <code> its padding indented the first line.
 */
export const MARKDOWN_PROSE =
  "min-w-0 text-reading text-kh-text [&_:is(p,ul,ol,dl,blockquote,h1,h2,h3,h4,h5,h6)]:max-w-measure [&_:is(h1,h2,h3,h4,h5,h6)]:scroll-mt-16 [&_h1]:mt-6 [&_h1]:mb-1 [&_h1]:text-display-lg [&_h1]:font-semibold [&_h1]:tracking-tight [&_h2]:mt-6 [&_h2]:mb-1 [&_h2]:text-display [&_h2]:font-semibold [&_h2]:tracking-tight [&_h3]:mt-5 [&_h3]:mb-1 [&_h3]:text-heading [&_h3]:font-semibold [&_h4]:mt-4 [&_h4]:mb-1 [&_h4]:text-subheading [&_h4]:font-semibold [&_h5]:mt-4 [&_h5]:mb-1 [&_h5]:text-reading [&_h5]:font-semibold [&_h6]:mt-4 [&_h6]:mb-1 [&_h6]:text-reading [&_h6]:font-semibold [&_h6]:text-kh-text-muted [&_li]:my-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_td]:border-t [&_td]:border-kh-border [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:bg-kh-bg-subtle [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_tr]:border-kh-border [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_blockquote:not([data-callout])]:border-l-[3px] [&_blockquote:not([data-callout])]:border-current [&_blockquote]:pl-4 [&_blockquote:not([data-callout])]:text-kh-text [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-kh-bg-subtle [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-body-sm [&_li.task-list-item_input]:absolute [&_li.task-list-item_input]:left-[var(--kh-task-left)] [&_li.task-list-item_input]:top-[6px] [&_li.task-list-item_input]:cursor-default [&_li.task-list-item_input]:opacity-100 [&_hr]:my-6 [&_hr]:border-kh-border";
