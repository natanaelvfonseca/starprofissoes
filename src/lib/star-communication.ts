export type QueueCandidate = {
  status: string; source_status: string | null; phone: string | null;
  currency_code: string; open_amount: number | null; due_date: string | null;
  phone_count: number; draft_phone?: string | null;
};
export function phoneDigits(phone: string | null) {
  return (phone ?? "").replace(/\D/g, "");
}
export function communicationReview(row: QueueCandidate): string[] {
  const reasons: string[] = [];
  const digits = phoneDigits(row.phone);
  if (row.status !== "open" || row.source_status === "not_returned") reasons.push("Situação financeira a conferir");
  if (!digits || !/^[+()0-9 .-]+$/.test(row.phone ?? "") || digits.length < 10 || digits.length > 15) reasons.push("Telefone inválido ou ausente");
  if (row.draft_phone && row.draft_phone !== digits) reasons.push("Telefone alterado após o rascunho");
  if (row.phone_count > 1) reasons.push("Telefone compartilhado ou duplicado");
  if (!["BRL", "ARS"].includes(row.currency_code)) reasons.push("Moeda a confirmar");
  if (row.open_amount === null || !Number.isFinite(row.open_amount) || row.open_amount <= 0) reasons.push("Valor a conferir");
  return reasons;
}
export function neutralFinancialMessage(language: "pt" | "es") {
  return language === "es"
    ? "Hola, somos del equipo de atención de Star Profissões. ¿Podemos conversar sobre tu inscripción? Por favor, confirmanos si sos la persona responsable de la inscripción."
    : "Olá, somos da equipe de atendimento da Star Profissões. Podemos conversar sobre sua matrícula? Por favor, confirme se você é a pessoa responsável pela matrícula.";
}
