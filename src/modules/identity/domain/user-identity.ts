/** Required attribution on surviving history only. Never a principal or directory entry. */
export const HISTORY_ACTOR_ID = "00000000-0000-0000-0000-000000000000";

export type UserIdentity = {
  id: string;
  emp_id: string;
  name: string;
  org_code: string;
};

export function validateUserIdentity(identity: UserIdentity): UserIdentity {
  if (identity.id === HISTORY_ACTOR_ID) throw new Error("A history actor cannot sign in.");
  const fields: Array<keyof UserIdentity> = ["id", "emp_id", "name", "org_code"];
  for (const field of fields) {
    if (typeof identity[field] !== "string" || identity[field].length === 0) {
      throw new Error(`Identity field ${field} must be a non-empty string.`);
    }
  }
  return { ...identity };
}
