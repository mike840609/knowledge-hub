"use client";

import { useSyncExternalStore } from "react";

const query = () => window.matchMedia?.("(hover: none) and (pointer: coarse)");

/** A touch device without hover: where the editor's controls follow the caret, and the phone formatting bar shows. */
export const usesTouch = () => query()?.matches ?? false;

function watch(changed: () => void) {
  const media = query();
  media?.addEventListener("change", changed);
  return () => media?.removeEventListener("change", changed);
}

/** The same for a component: false on the server and in the first frame, and right again when a mouse is connected. */
export const useTouch = () => useSyncExternalStore(watch, usesTouch, () => false);
