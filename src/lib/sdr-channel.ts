export function isSdrChannelName(name: unknown, unit: string): name is string {
  return typeof name === "string" && /^star_sdr_[a-f0-9]{32}_[a-f0-9]{16}$/.test(name) &&
    name.startsWith("star_sdr_" + unit.replace(/-/g, "").toLowerCase() + "_");
}
export const sdrConnectionActions = ["start", "stop", "enableInbound"] as const;
export function isSdrConnectionAction(value: unknown): value is typeof sdrConnectionActions[number] {
  return value === "start" || value === "stop" || value === "enableInbound";
}
