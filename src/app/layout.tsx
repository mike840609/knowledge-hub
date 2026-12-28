import type { Metadata } from "next";
import { urlMode } from "@/lib/hub-paths";
import { headers } from "next/headers";
import { NONCE_HEADER } from "@/lib/content-security-policy";
import "./globals.css";
import "./editor-format.css";
import { inter } from "./fonts";
import { NavigationProgress } from "@/components/shell/navigation-progress";
import { THEME_PRE_PAINT_SCRIPT } from "./theme-script";

export const metadata: Metadata = {
  title: "Knowledge Hub",
  description: "A Markdown knowledge workspace for writing, linking, and sharing.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // The middleware's nonce for this response (`middleware.ts`); without it the policy refuses the script.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    // The pre-paint script stamps data-theme on <html> before React hydrates,
    // on purpose (§12 of the design contract), so the server HTML never has it.
    // This silences that one attribute mismatch; it does not reach children.
    <html lang="en" data-workspace-urls={urlMode()} className={inter.variable} suppressHydrationWarning>
      <head>
        {/* A browser keeps a script's nonce out of the attribute once the policy has read it, so the
            element React hydrates has `nonce=""` where the server wrote the value. That is the
            platform working; without this it is reported as a mismatch on every page. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_PRE_PAINT_SCRIPT }} />
        {/* Discussions that open with their document (`note`) open before it is painted, so it never moves for them. The page
            streams in, so `arrival` waits for the panel to be shown, which may be a moment after the load event: only a page
            without one ends it there. The stylesheet says whether there is room for a rail (OwnerReviewPanel, review-rail-mode.ts). */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `
          try {
            const parts = location.pathname.split("/").filter(Boolean);
            const root = document.documentElement.dataset;
            const navWidth = Number(localStorage.getItem("kh:nav-width"));
            if (navWidth >= 240 && navWidth <= 480) document.documentElement.style.setProperty("--kh-nav-width", navWidth + "px");
            const knowledge = parts[0] === "w" && parts[2] === "knowledge";
            let note = knowledge && parts.length === 5 ? parts[4] : undefined;
            if (parts[0] === "d" && parts.length === 2 && /^[A-Za-z0-9_-]{21}[AQgw]$/.test(parts[1])) {
              const bytes = atob(parts[1].replaceAll("-", "+").replaceAll("_", "/") + "==");
              const hex = Array.from(bytes, b => b.charCodeAt(0).toString(16).padStart(2, "0")).join("");
              note = hex.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
            }
            if (knowledge || note) {
              try {
                const rows = JSON.parse(sessionStorage.getItem("kh.diagram-heights.v2") || "[]");
                for (const [id, height] of rows.slice(-32)) {
                  if (typeof id === "string" && /^[0-9a-f]{1,8}$/.test(id) && Number.isInteger(height) && height > 0 && height <= 4096) {
                    document.documentElement.style.setProperty("--kh-diagram-" + id, height + "px");
                  }
                }
              } catch {}
            }
            if (note) {
              const address = location.pathname;
              const arrival = new MutationObserver(() => {
                if (location.pathname !== address) return arrival.disconnect();
                const reviewed = Array.from(document.querySelectorAll("[data-review-awaiting]")).find(element => element.getClientRects().length > 0);
                if (!reviewed) return;
                arrival.disconnect();
                if (getComputedStyle(reviewed).getPropertyValue("--review-rail").trim() !== "inline") return;
                let closed = [];
                try { closed = JSON.parse(localStorage.getItem("kh:review-dismissed:" + note) || "[]"); } catch {}
                if (!Array.isArray(closed)) closed = [];
                if (!reviewed.dataset.reviewAwaiting.split(" ").some(id => id && !closed.includes(id))) return;
                reviewed.dataset.reviewInline = "";
                reviewed.dataset.reviewOpen = "";
              });
              arrival.observe(document, { childList: true, subtree: true });
              addEventListener("load", () => { if (!document.querySelector("[data-review-awaiting]")) arrival.disconnect(); });
            }
            if (note && localStorage.getItem("kh.focus.note." + note) === "true") {
              const focus = [localStorage.getItem("kh.focus.narrow") === "true" ? "narrow" : "normal"];
              if (localStorage.getItem("kh.focus.relaxed") === "true") focus.push("relaxed");
              for (const [key, choices] of [["font", ["Serif", "Mono"]], ["size", ["Small", "Large"]]]) {
                const stored = localStorage.getItem("kh.focus." + key);
                const choice = choices.find(value => JSON.stringify(value) === stored);
                if (choice) focus.push(choice);
              }
              root.initialFocus = focus.join(" ");
            } else if (localStorage.getItem("kh.document-full-width") === "true") {
              root.initialFullWidth = "true";
            }
          } catch {}
        ` }} />
      </head>
      <body className="antialiased">
        {children}
        <NavigationProgress />
      </body>
    </html>
  );
}
