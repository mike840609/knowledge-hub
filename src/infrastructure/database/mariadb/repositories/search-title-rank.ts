import { exactTitleRank, toLikePattern } from "@/modules/knowledge/domain/search-query";

/**
 * Distinguish API from Capital or Apiary without changing which rows match.
 * Only generate patterns for Latin letters and digits. Treat punctuation,
 * underscores and surrounding CJK as separators. LIKE folds widths, so the
 * word check must recognize both widths too.
 */
function wordPattern(phrase: string): string | null {
  const plain = phrase.normalize("NFKC");
  if (!/^[a-z0-9]+(?: [a-z0-9]+)*$/i.test(plain)) return null;
  const word = plain.replace(/[a-z0-9]/gi, c => `[${c}${String.fromCharCode(c.charCodeAt(0) + 0xfee0)}]`);
  const boundary = "[^a-zA-Z0-9Ａ-Ｚａ-ｚ０-９]";
  return `(^|${boundary})${word}($|${boundary})`;
}

/**
 * Rank before LIMIT. Exact titles lead, then whole words, then embedded
 * phrases. A prefix breaks ties in each group. Loose terms still rank by
 * title coverage and every contiguous phrase outranks them.
 */
export function searchTitleRank(column: "r.title" | "p.title", terms: readonly string[], phrase: string, parameters: unknown[]): string {
  if (!terms.length) return "0";
  const title = `${column} COLLATE utf8mb4_unicode_ci`;
  const pattern = toLikePattern(phrase);
  parameters.push(pattern, phrase, pattern.slice(1));
  const word = wordPattern(phrase);
  if (word) parameters.push(word);
  let loose = "0";
  if (terms.length > 1 || terms[0] !== phrase) {
    loose = terms.map(() => `(${title} LIKE ? ESCAPE '!')`).join(" + ");
    parameters.push(...terms.map(toLikePattern));
  }
  return `CASE WHEN ${title} LIKE ? ESCAPE '!' THEN
            CASE WHEN ${title} = ? THEN ${exactTitleRank(terms)}
                 ELSE ${terms.length + 1} + (${title} LIKE ? ESCAPE '!')${word ? ` + 2 * (${title} REGEXP ?)` : ""} END
          ELSE ${loose} END`;
}
