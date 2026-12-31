import type { Pool } from "mariadb";
import type { KnowledgeUnitOfWork, TransactionOptions } from "@/modules/knowledge/ports/unit-of-work";
import type { SourceUnitOfWork, SourceRepositories } from "@/modules/sources/ports/unit-of-work";
import type { HubIdentityUnitOfWork } from "@/modules/identity/application/hub-identity-resolver";
import { DomainError } from "@/modules/knowledge/domain/errors";
import { importError } from "@/modules/sources/domain/import-errors";
import { creatorQuotaLockName } from "./repositories/import-snapshots";
import { createRepositories } from "./repositories";
import { mapDatabaseError } from "./repositories/shared";

export class MariaDbUnitOfWork implements KnowledgeUnitOfWork, SourceUnitOfWork, HubIdentityUnitOfWork {
  constructor(private readonly pool: Pool) {}

  async run<T>(work: (repositories: SourceRepositories) => Promise<T>, options?: TransactionOptions): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      // Apply only to the next transaction. Writers must still re-read the
      // latest committed grants after locking, even on a reused connection.
      if (options?.readOnlySnapshot) {
        await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      }
      await connection.beginTransaction();
      const repositories = createRepositories(connection);
      const result = await work(repositories);
      await connection.commit();
      return result;
    } catch (error) {
      try { await connection.rollback(); } catch { /* preserve the original failure */ }
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    } finally {
      connection.release();
    }
  }

  /**
   * SELECT-only work on a pooled connection, without a transaction. The
   * session is READ COMMITTED, so each statement already takes its own
   * snapshot: a transaction would buy no consistency here and costs two
   * round trips (BEGIN and COMMIT).
   */
  async read<T>(work: (repositories: SourceRepositories) => Promise<T>): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      return await work(createRepositories(connection));
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    } finally {
      connection.release();
    }
  }

  async runWithCreatorQuotaLock<T>(
    creatorId: string,
    timeoutSeconds: number,
    work: (repositories: SourceRepositories) => Promise<T>,
  ): Promise<T> {
    const connection = await this.pool.getConnection();
    const lockName = creatorQuotaLockName(creatorId);
    try {
      const acquired = await connection.query<{ acquired: unknown }[]>("SELECT GET_LOCK(?, ?) AS acquired", [lockName, timeoutSeconds]);
      if (Number(acquired[0]?.acquired ?? 0) !== 1) {
        throw importError("IMPORT_APPLY_RETRYABLE", "Import quota could not be checked; retry the request.");
      }
      try {
        await connection.beginTransaction();
        const repositories = createRepositories(connection);
        const result = await work(repositories);
        await connection.commit();
        return result;
      } catch (error) {
        try { await connection.rollback(); } catch { /* preserve the original failure */ }
        if (error instanceof DomainError) throw error;
        throw mapDatabaseError(error);
      } finally {
        await connection.query("SELECT RELEASE_LOCK(?)", [lockName]);
      }
    } finally {
      connection.release();
    }
  }
}
