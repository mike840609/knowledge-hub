import { applicationServices } from "./composition";
export async function getSyncRunDetail(
  workspaceId: string,
  sourceId: string,
  runId: string,
  afterOrdinal = 0,
  unchanged = false,
) {
  const s = applicationServices();
  const { caller } = await s.establishTrustedCaller();
  try {
    return await s.syncReading.get(
      caller,
      workspaceId,
      sourceId,
      runId,
      afterOrdinal,
      unchanged,
    );
  } catch {
    return null;
  }
}

export async function getFolderUpdates(
  workspaceId: string,
  input: Parameters<
    ReturnType<typeof applicationServices>["folderUpdates"]["list"]
  >[2],
) {
  const s = applicationServices();
  const { caller } = await s.establishTrustedCaller();
  try {
    return await s.folderUpdates.list(caller, workspaceId, input);
  } catch {
    return null;
  }
}
