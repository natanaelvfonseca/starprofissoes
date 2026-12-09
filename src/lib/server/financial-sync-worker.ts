import { createFinancialSyncDrainer } from "@/lib/financial-sync-drain";
import { queryDb } from "@/lib/server/db";
import { ensureFinancialSchema } from "@/lib/server/financial-schema";
import { processNextFinancialSyncBatch } from "@/lib/server/financial";

export const startFinancialSyncWorker = createFinancialSyncDrainer({
  processBatch: (unitId) => processNextFinancialSyncBatch(unitId),
  hasActiveRun: async (unitId) => Boolean((await queryDb(
    "select 1 from app_financial_sync_runs where unit_id=$1 and provider='caez' and status in ('queued','running') limit 1",
    [unitId],
  )).rowCount),
  delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onError: () => console.error("[caez-sync] worker interrupted; use Sincronizar agora to resume"),
});


// Recover only previously requested runs after a container restart.
export async function resumePendingFinancialSyncs() {
  await ensureFinancialSchema();
  const pending = await queryDb<{unit_id:string}>(
    "select distinct unit_id from app_financial_sync_runs where provider='caez' and status in ('queued','running')",
  );
  for (const row of pending.rows) startFinancialSyncWorker(row.unit_id);
}
