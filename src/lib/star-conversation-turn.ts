import {classifyReply} from "./star-inbound.ts";
import type {PilotMessage} from "./star-pilot-response.ts";
// Adapted from Growup lib/agent-engine/edge/crm/debounce.ts:
// combine consecutive inbound messages in one turn, with a short anchored window.
export const DEBOUNCE_MS=15000;
export function groupedTurns(messages:PilotMessage[]){
 const turns:{role:"assistant"|"user";content:string}[]=[];
 for(const m of messages){
  const role=m.direction==="outbound"?"assistant":"user";
  const content=m.has_media?"[Anexo não analisado]":m.body;
  const prior=turns[turns.length-1];
  if(prior?.role===role)prior.content+="\n"+content;
  else turns.push({role,content});
 }
 return turns;
}
export function turnBatch(messages:PilotMessage[],initialProviderId:string,now=Date.now()){
 const first=messages.findIndex(m=>m.provider_id===initialProviderId&&m.direction==="outbound");
 if(first<0||messages.length>500)return null;
 const history=messages.slice(first);
 const last=history[history.length-1];
 if(last.direction!=="inbound"||Date.parse(last.message_at)<now-86400000)return null;
 let index=history.length-1;
 while(index>0&&history[index-1].direction==="inbound")index--;
 const batch=history.slice(index);
 if(Date.parse(batch[0].message_at)>now-DEBOUNCE_MS||Date.parse(last.message_at)>now-4000)return null;
 const inbound=history.filter(m=>m.direction==="inbound");
 const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 const stop=inbound.some(m=>["opt_out","wrong_number"].includes(classifyReply(m.body))||/\b(no me interesa|no insistan|no molesten|no conozco|no soy|numero equivocado|nao quero receber|nao sou|nao conheco|pare de cobrar|nao me chame)\b/.test(norm(m.body)));
 const review=inbound.some(m=>["dispute","paid_claim"].includes(classifyReply(m.body)))||batch.some(m=>m.has_media);
 return {last,batch,history,stop,review,turns:groupedTurns(history)};
}
export type ModelTurn={action:"reply"|"handoff"|"stop";text:string;summary:string};
export function parseModelTurn(raw:unknown):ModelTurn|null{
 if(!raw||typeof raw!=="object")return null;
 const v=raw as Record<string,unknown>;
 if(!["reply","handoff","stop"].includes(String(v.action))||typeof v.text!=="string"||typeof v.summary!=="string")return null;
 const text=v.text.trim(),summary=v.summary.trim();
 if(text.length>800||summary.length>500||!summary||v.action==="reply"&&!text)return null;
 // Until identity is verified and terms approved, no numeric values, payment links,
 // collection threats, exact deadlines, discounts or invented agreements in responses.
 if(/[0-9$€£]|https?:|www\.|\b(?:pix|cbu|alias bancario|cpf|dni)\b/i.test(text))return null;
 const normalized=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 if(/\b(vencid[oa]s?|atrasad[oa]s?|moros[oa]|morosidad|juicio|judicial|serasa|protesto|multa|embargo|amenaza|penalidad|negativacao|desconto aprovado|acuerdo confirmado|acuerdo cerrado|acordo fechado|documentacion retenida|documentacao retida)\b/.test(normalized))return null;
 // Generic support offers derail the financial conversation.
 if(v.action!=="stop"&&/\b(consultar sobre otra cosa|otra consulta sobre tu inscripcion|alguna otra consulta|outro assunto|alguma outra duvida|ajudar com outra coisa|revisemos juntos si hay algun saldo|ver si hay algun saldo pendiente)\b/.test(normalized))return null;
 return {action:v.action as ModelTurn["action"],text:v.action==="stop"?"":text,summary};
}
