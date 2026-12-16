import { parseMarkdown } from "@/shared/markdown/parse";

// Only parse CommonMark + GFM here. The editor's own schema, transforms
// and image policy still run in the owning editor context.
self.onmessage = ({ data }: MessageEvent<string>) => {
  try { self.postMessage(parseMarkdown(data)); }
  catch { self.postMessage(null); }
};
