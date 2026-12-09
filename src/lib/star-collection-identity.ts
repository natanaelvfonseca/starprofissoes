import { createHash } from "node:crypto";

/**
 * A planilha não é um livro-caixa: só estados inequívocos podem ser usados na cobrança.
 * Ausência e dúvida não significam título pago.
 */
/** Identidade estável de uma linha sem contrato/parcela (ex.: lista Star de valores a conferir).
 * Valor e data não participam para evitar duplicar a pessoa ao atualizar o montante.
 * Duplicidade no próprio arquivo é rejeitada pela importação. */
export function deriveSheetPersonKey(input: { spreadsheetId:string; name:string; phone:string; course:string }) {
  const normalize = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .trim().toLowerCase().replace(/\s+/g," ");
  const parts = ["sheet-person",input.spreadsheetId,normalize(input.name),input.phone.replace(/\D/g,""),normalize(input.course)];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export type CollectionStatus = "open" | "paid" | "cancelled" | "disputed" | "unverified";

export function normalizeCollectionStatus(value: string): CollectionStatus {
  const status = value.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().trim().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
  if (!status) return "unverified";
  if (/(^|_)(cancelado|cancelada|cancelamento)(_|$)/.test(status)) return "cancelled";
  if (/(^|_)(contestacao|contestado|contestada|disputa)(_|$)/.test(status)) return "disputed";
  if (/(^|_)(nao_pago|nao_paga|nao_recebido|nao_recebida|nao_quitado|nao_quitada|parcialmente_pago|pago_parcial|pagamento_parcial|em_aberto|inadimplente|pendente|atrasado|atrasada|vencido|vencida|aberto|aberta)(_|$)/.test(status))
    return "open";
  if (/^(pago|paga|quitado|quitada|liquidado|liquidada|recebido|recebida|pagamento_confirmado|pago_integral|totalmente_pago)$/.test(status))
    return "paid";
  return "unverified";
}

/** A mudança de saldo ou vencimento não duplica uma parcela com identificadores fortes. */
export function deriveCollectionExternalKey(input: {
  contract: string; installment: string; document: string;
  student: string; due: string; original: number; course: string; className: string;
}): string {
  const person = input.document || input.student.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
  const course = input.course.trim().toLowerCase();
  const className = input.className.trim().toLowerCase();
  const parts = input.contract && input.installment
    ? ["contract",input.contract.trim().toLowerCase(),input.installment.trim().toLowerCase()]
    : input.installment && person
    ? ["installment",person,input.installment.trim().toLowerCase(),course,className]
    : ["fallback",input.contract.trim().toLowerCase(),person,input.due,
       input.original.toFixed(2),course,className];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
