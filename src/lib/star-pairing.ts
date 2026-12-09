type PairingOperations = {
  read: () => Promise<string>;
  stop: () => Promise<void>;
  start: () => Promise<void>;
  delay: () => Promise<void>;
};
const active = (status: string) => ["WORKING","SCAN_QR_CODE","STARTING"].includes(status);

/** Recover an expired QR session without logging out or deleting authentication. */
export async function recoverPairing(initial: string, ops: PairingOperations): Promise<string> {
  if (active(initial)) return initial;
  let status = initial;
  if (status === "FAILED") {
    await ops.stop();
    for (let i = 0; i < 5; i++) {
      status = await ops.read();
      if (status === "STOPPED" || active(status)) break;
      await ops.delay();
    }
    if (active(status)) return status;
    if (status !== "STOPPED") throw new Error("A sessão anterior ainda não foi encerrada. Atualize o status e tente novamente.");
  }
  if (status !== "STOPPED") throw new Error("Estado da sessão indisponível. Atualize o status.");
  await ops.start();
  for (let i = 0; i < 6; i++) {
    status = await ops.read();
    if (active(status)) return status;
    if (i < 5) await ops.delay();
  }
  throw new Error("O WAHA não confirmou o novo pareamento. Atualize o status e tente novamente.");
}
