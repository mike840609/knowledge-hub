import type { Action } from "@/components/actions/action-registry";

/** Empty palettes serve the current task; typed searches keep all matches. */
export function prioritizePaletteActions(actions: readonly Action[], pathname: string, query: string): readonly Action[] {
  if (query.trim()) return actions;
  const priority = { document: 0, folder: 0, create: 1, navigate: 2 };
  return actions.filter(action => {
    if (action.group !== "navigate" || action.effect.kind !== "navigate") return true;
    const href = action.effect.href.split("?")[0];
    return pathname !== href && !pathname.startsWith(`${href}/`);
  }).slice().sort((a, b) => priority[a.group] - priority[b.group]);
}

/**
 * Full labels and page keywords are shortcuts. A keyword on the open
 * document can also be a title ("Share" used to copy a private link).
 * Only give that keyword Enter after a successful search rules the title out.
 */
export function splitPaletteActions(actions: readonly Action[], query: string, titles: readonly { title: string }[] | null) {
  const needle = query.toLowerCase();
  const labels: Action[] = [];
  const keywords: Action[] = [];
  const others: Action[] = [];
  for (const action of actions) {
    const label = action.label.toLowerCase();
    if (label === needle || label.replace(/…$/, "") === needle) labels.push(action);
    else if (action.keywords.some(keyword => keyword.toLowerCase() === needle)) keywords.push(action);
    else others.push(action);
  }
  const waitForTitle = !titles || titles.some(hit => hit.title.trim().normalize("NFKC").toLowerCase() === needle);
  const before = [...labels, ...keywords.filter(action => !waitForTitle || action.group !== "document")];
  const after = [...keywords.filter(action => waitForTitle && action.group === "document"), ...others];
  return { before, after };
}
