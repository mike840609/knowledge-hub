/** "1 image", "12 images". */
export const imageCount = (images: number) => `${images} ${images === 1 ? "image" : "images"}`;

/** A size to compare others with: "310 KB", "42.3 MB", "1.2 GB". */
export function formatSize(bytes: number): string {
  const kilobytes = Math.round(bytes / 1024);
  // Rounded before the unit is chosen, so nothing reads "1024 KB".
  if (kilobytes < 1024) return `${bytes > 0 ? Math.max(1, kilobytes) : 0} KB`;
  const megabytes = (bytes / 1024 ** 2).toFixed(1);
  return Number(megabytes) < 1024 ? `${megabytes} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
