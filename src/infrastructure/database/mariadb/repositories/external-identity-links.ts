import type { ExternalIdentityLink, LinkedAccount } from "@/modules/identity/domain/external-company-identity";
import type { ExternalIdentityLinkRepository } from "@/modules/identity/ports/external-identity-link-repository";
import type { DbRow, QueryConnection } from "./shared";
import { asDate, asRequiredString } from "./shared";

function asSubject(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return Buffer.from(value).toString("utf8");
  throw new Error("Database returned an invalid identity subject.");
}

function mapLink(row: DbRow): ExternalIdentityLink {
  return {
    id: asRequiredString(row.id, "identity link id"),
    provider: asRequiredString(row.provider, "identity link provider"),
    subject: asSubject(row.subject_bytes),
    hubUserId: asRequiredString(row.hub_user_id, "identity link hub user"),
    createdAt: asDate(row.created_at),
    lastSeenAt: asDate(row.last_seen_at),
  };
}

function toSubjectBytes(subject: string): Buffer {
  return Buffer.from(subject, "utf8");
}

export class MariaDbExternalIdentityLinkRepository implements ExternalIdentityLinkRepository {
  constructor(private readonly connection: QueryConnection) {}

  async findAccount(provider: string, subject: string): Promise<LinkedAccount | null> {
    const [row] = await this.connection.query<DbRow[]>(
      `SELECT l.id, l.provider, l.subject_bytes, l.hub_user_id, l.created_at, l.last_seen_at, u.emp_id, u.name, u.org_code, u.account, u.name_en
       FROM external_identity_links l JOIN users u ON u.id = l.hub_user_id WHERE l.provider = ? AND l.subject_bytes = ?`,
      [provider, toSubjectBytes(subject)],
    );
    if (!row) return null;
    const link = mapLink(row);
    return {
      link,
      user: {
        id: link.hubUserId, emp_id: String(row.emp_id), name: String(row.name), org_code: String(row.org_code),
        account: row.account == null ? null : String(row.account), nameEn: row.name_en == null ? null : String(row.name_en),
      },
    };
  }

  async findByProviderHubUser(provider: string, hubUserId: string): Promise<ExternalIdentityLink | null> {
    const rows = await this.connection.query<DbRow[]>(
      "SELECT id, provider, subject_bytes, hub_user_id, created_at, last_seen_at FROM external_identity_links WHERE provider = ? AND hub_user_id = ?",
      [provider, hubUserId],
    );
    return rows[0] ? mapLink(rows[0]) : null;
  }

  async insert(link: ExternalIdentityLink): Promise<void> {
    await this.connection.query(
      "INSERT INTO external_identity_links (id, provider, subject_bytes, hub_user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
      [link.id, link.provider, toSubjectBytes(link.subject), link.hubUserId, link.createdAt, link.lastSeenAt],
    );
  }

  async touchLastSeen(id: string, lastSeenAt: Date): Promise<void> {
    await this.connection.query("UPDATE external_identity_links SET last_seen_at = ? WHERE id = ?", [lastSeenAt, id]);
  }
}
