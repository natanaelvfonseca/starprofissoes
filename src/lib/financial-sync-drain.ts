/** Single-flight drain; DB leases also protect against other server processes. */
export function createFinancialSyncDrainer(deps: {
  processBatch: (unitId: string) => Promise<{ processed: boolean; completed?: boolean }>;
  hasActiveRun: (unitId: string) => Promise<boolean>;
  delay: (ms: number) => Promise<void>;
  onError: () => void;
}) {
  const workers = new Map<string, Promise<void>>();
  return function start(unitId: string): boolean {
    if (workers.has(unitId)) return false;
    // Defer to the next microtask so the entry is registered before any work.
    const task = Promise.resolve().then(async () => {
      while (await deps.hasActiveRun(unitId)) {
        const result = await deps.processBatch(unitId);
        if (result.completed) break;
        // A batch may be leased by another instance or a prior server process.
        await deps.delay(result.processed ? 250 : 15_000);
      }
    }).catch(() => deps.onError()).finally(() => {
      workers.delete(unitId);
    });
    workers.set(unitId, task);
    return true;
  };
}
