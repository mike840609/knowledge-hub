"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Input } from "@/components/ui/input";

function offsetLabel(minutes: number): string {
  const absolute = Math.abs(minutes);
  return `UTC${minutes < 0 ? "-" : "+"}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
}

/**
 * The zone the dates of the enclosing form are read in: named, and sent beside a date. The browser's own,
 * unless the address already gives one for the dates in force. Without JavaScript it is UTC.
 */
export function TaskSearchDateZone({ offsetMinutes, hasDate }: { offsetMinutes: number; hasDate: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [zone, setZone] = useState(offsetMinutes);
  const [dated, setDated] = useState(hasDate);
  useEffect(() => {
    setDated(hasDate);
    setZone(hasDate ? offsetMinutes : -new Date().getTimezoneOffset());
  }, [hasDate, offsetMinutes]);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    // While capturing, and committed at once: the live search reads the form later in this same event.
    const follow = () => {
      const dates = new FormData(form);
      const now = Boolean(dates.get("from") || dates.get("to"));
      flushSync(() => {
        setDated(now);
        if (!now) setZone(-new Date().getTimezoneOffset());
      });
    };
    form.addEventListener("input", follow, true);
    return () => form.removeEventListener("input", follow, true);
  }, []);
  return (
    <>
      <Input type="hidden" name="offset" value={zone} disabled={!dated} readOnly />
      <p ref={ref} className="text-caption text-kh-text-muted">Dates use {offsetLabel(zone)}.</p>
    </>
  );
}
