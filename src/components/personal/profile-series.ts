import { PROFILE_SOURCES, type ProfileCounts, type ProfileSourceKind } from "@/modules/personal/domain/personal-profile";

export const sourceLabels: Record<ProfileSourceKind, string> = {
  notes: "Knowledge", agent: "Agent", synced: "Folder Sync",
};

// Largest remainder rounding keeps independent labels at a combined 100%.
// Integer remainders give equal fractions a stable tie break in legend order.
export function sourceShares(counts: ProfileCounts) {
  const total = counts.articles;
  if (!total) return { notes: "—", agent: "—", synced: "—" };
  const shares = PROFILE_SOURCES.map(key => ({
    key, percent: Math.floor(counts[key] * 100 / total), remainder: counts[key] * 100 % total,
  }));
  const remaining = 100 - shares.reduce((sum, share) => sum + share.percent, 0);
  const labels = { notes: "", agent: "", synced: "" };
  shares.sort((a, b) => b.remainder - a.remainder).forEach(({ key, percent }, index) => {
    labels[key] = `${percent + Number(index < remaining)}%`;
  });
  return labels;
}
