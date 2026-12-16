// Mermaid needs live SVG metrics. Contain its temporary tree so measuring it
// cannot resize the document or create a page scrollbar.
export async function inLayoutContainer<T>(draw: (container: HTMLElement) => Promise<T>): Promise<T> {
  const container = document.createElement("div");
  container.setAttribute("aria-hidden", "true");
  container.inert = true;
  Object.assign(container.style, {
    position: "fixed", inset: "0", contain: "strict", opacity: "0", pointerEvents: "none",
  });
  document.body.appendChild(container);
  try { return await draw(container); }
  finally { container.remove(); }
}

// A flowchart can put a whole chain on one line. Count edges as well as
// lines, without trying to parse the diagram a second time.
export function heavyLayout(source: string) {
  return source.length >= 1000 || (source.match(/\n|-->|==>|-\.->|->>/g)?.length ?? 0) >= 24;
}

export async function waitForQuiet(wanted: () => boolean) {
  const events = ["keydown", "input", "pointerdown", "scroll", "wheel"];
  let active = false;
  const interrupt = () => { active = true; };
  for (const type of events) window.addEventListener(type, interrupt, { capture: true, passive: true });
  try {
    do {
      active = false;
      await new Promise<void>(resolve => setTimeout(resolve, 180));
      if (!wanted()) return;
      if (!active && window.requestIdleCallback) {
        await new Promise<void>(resolve => window.requestIdleCallback(() => resolve(), { timeout: 400 }));
      }
    } while (active && wanted());
  } finally {
    for (const type of events) window.removeEventListener(type, interrupt, true);
  }
}
