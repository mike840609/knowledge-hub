"use client";

import { useEffect, useRef } from "react";
import { ListFilter, X } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { isCompositionKey } from "@/lib/shortcut-keys";

export function TreeFilter({ value, onChange, onClose }: { value: string; onChange: (value: string) => void; onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  return (
    <div onKeyDown={(event) => {
      if (event.key === "Escape" && !isCompositionKey(event.nativeEvent)) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }} className="flex min-h-8 items-center gap-2 rounded-md bg-kh-bg-hover px-2.5 text-kh-text-muted focus-within:ring-2 focus-within:ring-kh-focus">
      <label className="sr-only" htmlFor="tree-filter">
        Filter documents and sources
      </label>
      <ListFilter className="h-4 w-4 shrink-0" aria-hidden="true" />
      <input
        ref={inputRef}
        id="tree-filter"
        type="search"
        aria-keyshortcuts="Escape"
        placeholder="Filter documents and sources"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="kh-field h-8 min-w-0 flex-1 appearance-none bg-transparent text-body text-kh-text outline-none placeholder:text-kh-text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? <Tooltip label="Clear filter"><button type="button" aria-label="Clear document filter" onClick={() => { onChange(""); inputRef.current?.focus(); }} className="flex kh-control kh-icon-control h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-kh-bg-selected hover:text-kh-text kh-focus-ring"><X className="h-3.5 w-3.5" aria-hidden="true" /></button></Tooltip> : null}
    </div>
  );
}
