import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { DomainError } from "@/shared/domain/errors";
import { UPDATES_READ_KEY, updatesReadThrough } from "../domain/updates-read";
import type { PersonalPreferencesService } from "./personal-preferences-service";

const ISO_MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ATTEMPTS = 3;

/** Clears the caller's own folder updates. The preferences service decides whose My Space it is. */
export class UpdatesReadService {
  constructor(private readonly preferences: PersonalPreferencesService) {}

  /** `through` is the newest update the reader was shown: what came after it stays unread. */
  async markAllRead(caller: CallerContext, workspaceId: string, through: string): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      const saved = await this.preferences.get(caller, workspaceId, UPDATES_READ_KEY);
      const asked = ISO_MOMENT.test(through) ? new Date(through).getTime() : Number.NaN;
      if (Number.isNaN(asked)) throw new DomainError("INVALID_REQUEST", "Provide the time of the newest update shown.");
      const moment = Math.min(asked, Date.now());
      if (moment <= (updatesReadThrough(saved.value)?.getTime() ?? 0)) return;
      try {
        await this.preferences.put(caller, workspaceId, UPDATES_READ_KEY, { through: new Date(moment).toISOString() }, saved.version);
        return;
      } catch (error) {
        // Another tab cleared them meanwhile: look again, since it may have cleared less.
        if (!(error instanceof DomainError) || error.code !== "PERSONAL_ITEM_CONFLICT" || attempt === ATTEMPTS) throw error;
      }
    }
  }
}
