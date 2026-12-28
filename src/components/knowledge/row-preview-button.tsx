"use client";

import { ActionIcon } from "@/components/actions/action-icon";
import type { KeyboardEvent } from "react";
import { ROW_PEEK_SHORTCUT, type Action } from "@/components/actions/action-registry";
import { matchesShortcut } from "@/lib/shortcut-keys";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { requestPeek, type PeekRequest } from "./peek-request";

/** Keep focus tied to the actual link, checkbox or preview button that opened the pane. */
export function handleRowPreviewKey(event: KeyboardEvent<HTMLElement>, { documentId, sourceId }: PeekRequest) {
  if (event.defaultPrevented || !matchesShortcut(event.nativeEvent, ROW_PEEK_SHORTCUT)) return false;
  event.preventDefault();
  requestPeek({ documentId, sourceId, opener: event.target as HTMLElement });
  return true;
}

export function RowPreviewButton({ actions, label, className, tabIndex, withShortcut }: {
  actions: readonly Action[];
  label: string;
  className: string;
  /** For a list whose rows share one Tab stop. */
  tabIndex?: number;
  /** Only on lists where the primary control also supports Alt+Enter. */
  withShortcut?: boolean;
}) {
  const action = actions.find(({ id }) => id === "document.open-side-peek");
  if (action?.effect.kind !== "side-peek") return null;
  const { documentId, sourceId } = action.effect;
  const shortcut = withShortcut ? ROW_PEEK_SHORTCUT : action.shortcut;
  return (
    <span className={`kh-peek-trigger ${className}`}>
      <Tooltip label={action.label} shortcut={shortcut}>
        <Button
          variant="ghost"
          size="sm"
          icon
          tabIndex={tabIndex}
          aria-keyshortcuts={shortcut}
          onKeyDown={withShortcut ? event => handleRowPreviewKey(event, { documentId, sourceId }) : undefined}
          aria-label={`${action.label}: ${label}`}
          onClick={(event) => requestPeek({ documentId, sourceId, opener: event.currentTarget })}
        >
          <ActionIcon name={action.icon} className="size-3.5" />
        </Button>
      </Tooltip>
    </span>
  );
}
