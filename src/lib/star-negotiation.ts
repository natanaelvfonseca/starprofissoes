import {classifyReply,type ReplyIntent} from "./star-inbound.ts";
import type {FinancialContext} from "./star-inbox-financial-context.ts";
import type {EmployeePolicy} from "./star-financial-employee.ts";

export type NegotiationRoute="pause"|"verify_identity"|"review"|"secretary"|"clarify";
export type NegotiationGuidance={intent:ReplyIntent;route:NegotiationRoute;summary:string;language:"pt"|"es"|null;reasons:string[];policyConfigured:boolean;policy:EmployeePolicy;canOffer:false;canSend:false};
type Incoming={body:string;has_media:boolean};
const hardStops:ReplyIntent[]=["opt_out","wrong_number","dispute","paid_claim"];
const summaries:Record<ReplyIntent,string>={
 opt_out:"Pedido de interrupção de contato",wrong_number:"Número incorreto",dispute:"Contestação do débito",
 paid_claim:"Pagamento informado",installments:"Interesse em parcelar",full_payment:"Interesse em pagamento integral",other:"Resposta sem intenção financeira conclusiva"
};
/** Internal guidance only. No payment claims, external replies, or changes of stage. */
export function negotiationGuidance(context:FinancialContext,messages:Incoming[],policy:EmployeePolicy,configured:boolean):NegotiationGuidance{
 const intents=messages.filter(m=>!m.has_media).map(m=>classifyReply(m.body));
 const historicalStop=hardStops.find(i=>intents.includes(i));
 const last=messages[messages.length-1];
 const intent=historicalStop??(last&&!last.has_media?classifyReply(last.body):"other");
 const c=context.candidate;
 const reasons:string[]=[];
 if(!configured)reasons.push("Direção ainda não definiu a política de negociação.");
 if(!c)reasons.push("Cadastro sem correspondência única de telefone.");
 else{
  reasons.push(...c.reviewReasons);
  if(!c.language)reasons.push("Idioma do responsável não confirmado.");
  if(c.financialStatus!=="open"||c.sourceStatus==="not_returned")reasons.push("Situação financeira exige conferência.");
  if(c.amount===null||!Number.isFinite(c.amount)||c.amount<=0||!["BRL","ARS"].includes(c.currency))reasons.push("Saldo ou moeda a conferir.");
  if(!c.dueDate)reasons.push("Vencimento não informado.");
 }
 let route:NegotiationRoute="clarify";
 if(historicalStop||c&&["suspended","wrong_number","disputed","payment_review","settled","agreement","no_return"].includes(c.stage))route="pause";
 else if(c?.stage==="secretary")route="secretary";
 else if(!c||!context.identityVerified)route="verify_identity";
 else if(reasons.length)route="review";
 else if(intent==="installments"||intent==="full_payment")route="secretary";
 if(intent==="installments"||intent==="full_payment")reasons.push("Interesse identificado; encaminhar à secretaria após conferir identidade e saldo.");
 if(last?.has_media)reasons.push("Anexo exige análise humana.");
 if(historicalStop)reasons.push("Suspender novas cobranças; revisar a solicitação antes de qualquer retomada.");
 return {intent,route,summary:summaries[intent],language:c?.language??null,reasons:[...new Set(reasons)],policyConfigured:configured,policy,canOffer:false,canSend:false};
}
