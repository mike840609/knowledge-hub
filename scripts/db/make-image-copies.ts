import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { THUMBNAIL_WIDTH } from "@/lib/image-sizes";
import { imageCopies } from "@/server/image-copies";

/**
 * The smaller copies of images uploaded before they were made at upload (image storage design §1).
 * Until it has run those images load at full size, and nothing else differs.
 *
 * One image is in memory at a time. Its copies are stored in a transaction of their own, all or
 * none, so this can be stopped at any point, run again, and run while the application serves
 * traffic. It only ever adds rows to `knowledge_asset_copies`.
 */
export type ImageCopiesResult = { found: number; copied: number; failed: number };

// An image that no copy would make smaller is looked at again each run. There are few, and they are small.
const WITHOUT_COPIES = `FROM knowledge_assets a
  WHERE a.uploaded_by IS NOT NULL AND a.mime_type = 'image/webp' AND JSON_VALUE(a.metadata, '$.width') > ${THUMBNAIL_WIDTH}
    AND NOT EXISTS (SELECT 1 FROM knowledge_asset_copies c WHERE c.asset_id = a.id)`;

export async function makeImageCopies(pool: Pool, { dryRun = false, batchSize = 200, onError = console.error, onBatch }: {
  dryRun?: boolean; batchSize?: number; onError?: (message: string) => void; onBatch?: (result: ImageCopiesResult) => void;
} = {}): Promise<ImageCopiesResult> {
  if (dryRun) {
    const [{ found }] = await pool.query<{ found: number }[]>(`SELECT COUNT(*) AS found ${WITHOUT_COPIES}`);
    return { found, copied: 0, failed: 0 };
  }
  const unitOfWork = new MariaDbUnitOfWork(pool);
  const result = { found: 0, copied: 0, failed: 0 };
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const batch = await pool.query<{ id: string }[]>(`SELECT a.id ${WITHOUT_COPIES} AND a.id > ? ORDER BY a.id LIMIT ?`, [after, batchSize]);
    if (batch.length === 0) return result;
    for (const { id } of batch) {
      result.found += 1;
      try {
        const original = await unitOfWork.read(r => r.assetStorage.get(id));
        const copies = original ? await imageCopies(original) : [];
        if (copies.length === 0) continue;
        await unitOfWork.run(r => r.assetStorage.putCopies(id, copies));
        result.copied += 1;
      } catch (error) {
        // Also an image its owner deleted in the meantime. It is gone from the next run.
        result.failed += 1;
        onError(`Image ${id} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    after = batch[batch.length - 1].id;
    onBatch?.(result);
  }
}

const HELP = `Usage: npm run db:make-image-copies [-- --dry-run] [--target dev|test|e2e]

Makes the smaller copies of images uploaded before migration 043, so that pages
load a size that fits. Images without copies keep working at full size.
One image at a time. Safe to stop, to run again, and to run while the
application is serving traffic.

  --dry-run   Only count the images that have no copies yet.
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(HELP);
    return;
  }
  const dryRun = args.includes("--dry-run");
  const targetIndex = args.indexOf("--target");
  const target = targetIndex === -1 ? "dev" : args[targetIndex + 1];
  const known = args.every((arg, index) => arg === "--dry-run" || arg === "--target" || index === targetIndex + 1 && targetIndex !== -1);
  if (!known || (target !== "dev" && target !== "test" && target !== "e2e")) {
    throw new Error("Invalid arguments. Expected: [--dry-run] [--target dev|test|e2e].");
  }
  const pool = createDatabasePool(databaseConfig(target));
  try {
    const { found, copied, failed } = await makeImageCopies(pool, { dryRun, onBatch: done => console.log(`${done.found} image(s) looked at.`) });
    if (dryRun) console.log(`Image copies: ${found} image(s) have none yet. Nothing was changed.`);
    else console.log(`Image copies: made for ${copied} image(s). ${found - copied - failed} needed none. ${failed} failed.`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
