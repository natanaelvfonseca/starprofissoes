import { resumePendingFinancialSyncs } from "./financial-sync-worker";

export default function financialSyncStartup() {
  if (!process.env.DATABASE_URL) return;
  void resumePendingFinancialSyncs().catch(() => console.error("[caez-sync] pending run recovery unavailable"));
}
