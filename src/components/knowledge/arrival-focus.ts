/**
 * Puts the caret in a page that has just arrived, and keeps it there past a menu closing in the same
 * commit. The menu decides to hand focus back to its button while the field does not have it yet, and
 * does so in a microtask, over the field: the note was open and the writer's keys went to the button.
 * That microtask is queued before this one, and no key or press of the writer's can come between.
 */
export function focusArrival(place: () => void): void {
  place();
  const placed = document.activeElement;
  // A field that took no focus has none to keep.
  if (placed === document.body) return;
  queueMicrotask(() => {
    if (placed?.isConnected && document.activeElement !== placed) place();
  });
}
