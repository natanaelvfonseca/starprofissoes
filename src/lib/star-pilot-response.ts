import {classifyReply} from "./star-inbound.ts";
export type PilotMessage={id:string;body:string;has_media:boolean;direction:string;message_at:string;provider_id:string};
export type PilotDecision={route:"review"|"stop"|"reply";reason:string;body:string|null;inboundId:string};
export function pilotResponse(messages:PilotMessage[],initialProviderId:string,language:"es"|"pt",now=Date.now()):PilotDecision|null{
 const initial=messages.findIndex(m=>m.provider_id===initialProviderId&&m.direction==="outbound");
 if(initial<0||messages.length>500||messages.length===initial+1)return null;
 const after=messages.slice(initial+1);
 if(after.some(m=>m.direction==="outbound"))return null;
 const last=after[after.length-1];
 if(last.direction!=="inbound"||Date.parse(last.message_at)<now-24*3600000||Date.parse(last.message_at)>now-15000)return null;
 const stop=after.some(m=>{
  const normalized=m.body.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  return ["opt_out","wrong_number","dispute","paid_claim"].includes(classifyReply(m.body))||
   /\b(no me interesa|no quiero|no insistan|no molesten|no conozco|no soy|equivocad[oa]|bloque|denuncia|estafa|ya pag|no debo|no tengo|no correspon|no quiero saber|nao quero|nao sou|nao conheco|pare|nao devo|ja pag)\b/.test(normalized);
 });
 if(stop)return {route:"stop",reason:"Interrupção ou situação que exige conferência humana",body:null,inboundId:last.id};
 if(after.some(m=>m.has_media)||!last.body.trim())return {route:"review",reason:"Anexo ou resposta sem texto; analisar manualmente",body:null,inboundId:last.id};
 const body=language==="es"?"Hola, gracias por responder. Soy la asistente virtual de Star Profissões. Tu mensaje quedó registrado para que nuestra secretaría pueda revisar tu consulta y continuar la atención.":"Olá, obrigada por responder. Sou a assistente virtual da Star Profissões. Sua mensagem ficou registrada para nossa secretaria analisar sua solicitação e continuar o atendimento.";
 return {route:"reply",reason:"Retorno inicial e encaminhamento para revisão da secretaria",body,inboundId:last.id};
}
