export type DebtCurrency = "BRL" | "ARS" | "UNKNOWN";

/** Preserve the currency explicitly instead of using an ambiguous $ symbol. */
export function formatDebtMoney(
  amount: number | null | undefined,
  currency: DebtCurrency,
): string {
  if (amount == null || !Number.isFinite(amount)) return "Valor a confirmar";
  const formatted = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  if (currency === "BRL") return "R$ " + formatted;
  if (currency === "ARS") return "ARS " + formatted;
  return formatted + " · moeda a confirmar";
}
