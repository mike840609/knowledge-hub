"use client";

import { blockOrigin, readerDocumentPath } from "./editor-location";
import { createRoot } from "react-dom/client";
import dynamic from "next/dynamic";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { Ctx } from "@milkdown/kit/ctx";
import { getMarkdown } from "@milkdown/kit/utils";
import type { Session } from "./agent-dialog";
import { sectionAt } from "./agent-excerpts";

const AgentDialog = dynamic(() => import("./agent-dialog").then(module => module.AgentDialog), { loading: () => null });

/** Scope the collected passages to this editor, including teardown on navigation. */
export function agentTool(view: EditorView, ctx: Ctx, buttons: HTMLElement) {
  const origin = blockOrigin(readerDocumentPath(view.dom));
  if (!origin || !view.dom.closest(".kh-document-pane")) return;
  const session: Session = { excerpts: [] };
  let dispose: (() => void) | undefined;
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "kh-control rounded-md px-2 py-1 text-body-sm font-medium text-kh-text hover:bg-kh-bg-hover";
  trigger.setAttribute("aria-label", "Agent tools");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.textContent = "Agent";
  trigger.addEventListener("mousedown", event => event.preventDefault());
  trigger.addEventListener("click", () => {
    if (dispose || !view.editable || view.state.selection.empty) return;
    const original = view.state;
    const title = view.dom.closest(".kh-document-pane")?.querySelector<HTMLTextAreaElement>("textarea[name=title]")?.value || view.dom.querySelector("h1")?.textContent || document.title;
    const source = [title, location.origin + readerDocumentPath(view.dom)].join("\n");
    const range = sectionAt(original.doc, original.selection);
    const serialize = (selected: { from: number; to: number }) => {
      try { return getMarkdown(selected)(ctx).trimEnd(); }
      catch { return ""; }
    };
    const markdown = serialize(original.selection);
    const root = createRoot(document.createElement("div"));
    dispose = () => {
      dispose = undefined;
      queueMicrotask(() => { root.unmount(); if (!view.isDestroyed) view.focus(); });
    };
    root.render(<AgentDialog {...{ markdown, section: range ? serialize(range) : "", source, workspace: origin.workspaceId, view, original, session, close: dispose }} />);
  });
  buttons.append(trigger);
  return () => dispose?.();
}
