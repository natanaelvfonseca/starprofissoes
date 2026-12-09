export const manualKinds = ["inbound", "outbound", "note"] as const;
export type ManualKind = typeof manualKinds[number];
export function parseManualEntry(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (typeof body.kind !== "string" || !manualKinds.includes(body.kind as ManualKind)) return null;
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content || content.length > 3000) return null;
  const channel = body.kind === "note" ? "internal" : body.channel;
  if (channel !== "internal" && channel !== "phone" && channel !== "email" && channel !== "other" && channel !== "in_person") return null;
  if (body.kind !== "note" && channel === "internal") return null;
  return { kind: body.kind as ManualKind, content, channel };
}
export function parsePromiseAmount(value: string) {
  const clean = value.trim();
  if (!/^[0-9]+(?:[,.][0-9]{1,2})?$/.test(clean)) return null;
  const amount = Number(clean.replace(",", "."));
  return Number.isFinite(amount) && amount > 0 && amount <= 1_000_000_000 ? amount : null;
}
