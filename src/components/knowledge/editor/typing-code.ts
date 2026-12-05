import { PluginKey } from "@milkdown/kit/prose/state";

/**
 * The phone formatting bar's "typing code" mode at a caret (2026-12-05 mobile format bar spec): `true` while Inline code
 * is on and typing continues on the line. Its own file so `slash-commands.ts` can end the mode when it writes a `/`
 * without importing the bar, which imports it.
 */
export const typingCode = new PluginKey<boolean>("khMobileFormatBar");
