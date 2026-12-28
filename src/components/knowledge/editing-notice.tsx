"use client";

import { useEffect, useState } from "react";

// A presence hint only. The revision check on writes remains authoritative.
function watchEditors(key: string, notify: (shared: boolean) => void) {
  if (typeof BroadcastChannel !== "function") return;
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const peers = new Map<string, number>();
  let channel: BroadcastChannel | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const send = (kind: "join" | "here" | "leave") => channel?.postMessage({ id, kind });
  function start() {
    if (channel) return;
    try {
      channel = new BroadcastChannel(key);
    } catch {
      return; // Storage access may be restricted.
    }
    channel.onmessage = ({ data }) => {
      if (typeof data?.id !== "string" || data.id === id) return;
      if (data.kind === "leave") peers.delete(data.id);
      else if (data.kind === "join" || data.kind === "here") {
        peers.set(data.id, Date.now());
        if (data.kind === "join") send("here");
      }
      notify(peers.size > 0);
    };
    send("join");
    // Crashed tabs cannot announce departure. Allow for background timer throttling.
    timer = setInterval(() => {
      for (const [peer, last] of peers) if (Date.now() - last > 150_000) peers.delete(peer);
      notify(peers.size > 0);
      send("here");
    }, 30_000);
  }
  function stop() {
    clearInterval(timer);
    send("leave");
    channel?.close();
    channel = undefined;
    peers.clear();
  }
  const resume = () => { notify(peers.size > 0); start(); };
  resume();
  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", resume);
  return () => {
    window.removeEventListener("pagehide", stop);
    window.removeEventListener("pageshow", resume);
    stop();
  };
}

export function useOffline(): boolean {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("pageshow", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("pageshow", update);
    };
  }, []);
  return offline;
}

/** `willSave`: nothing but the connection stands in the way of the save, so it can be promised. */
export function EditingNotice({ userId, documentId, offline, willSave }: { userId: string; documentId: string; offline: boolean; willSave: boolean }) {
  const [shared, setShared] = useState(false);
  useEffect(() => watchEditors(JSON.stringify(["kh:editing", userId, documentId]), setShared), [userId, documentId]);
  return <div role="status" className="mb-3 rounded-md border border-kh-warning px-3 py-2 text-body-sm empty:hidden">
    {offline && <p>You&apos;re offline.{willSave ? " Your text is kept here and will save when you reconnect." : ""}</p>}
    {shared && <p>This document is open in another tab. Edit in one tab at a time to avoid conflicting changes.</p>}
  </div>;
}
