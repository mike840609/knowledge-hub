/** Check the temporary tree's marker before even a workspace read, which can provision a personal workspace. */
export async function screenshotWorkspace(origin: string, marker: string, exited: () => boolean): Promise<string> {
  for (let attempt = 0; attempt < 1200; attempt++) {
    if (exited()) throw Error(`${origin} exited; see coverage/agent-logs/ui-review-*.log`);
    const probe = await fetch(`${origin}/ui-review-run.txt`, { redirect: "manual", signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (probe) {
      if (!probe.ok || await probe.text() !== marker) throw Error(`${origin} belongs to another server; refusing to seed`);
      const response = await fetch(`${origin}/api/workspaces`, { redirect: "error", signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw Error(`Workspace lookup failed (${response.status})`);
      const workspace = (await response.json()).items.find((w: { type: string }) => w.type === "PERSONAL");
      if (!workspace?.id || exited()) throw Error("No active screenshot workspace");
      return workspace.id;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw Error(`${origin} never answered; see coverage/agent-logs/ui-review-*.log`);
}
