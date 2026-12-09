export type ReplyIntent="opt_out"|"wrong_number"|"dispute"|"paid_claim"|"installments"|"full_payment"|"other";
export function classifyReply(body:string):ReplyIntent{
 const s=body.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
 // An explicit refusal to the current financial approach must end the automated contact.
 if(/^(?:no[ ,.!]*no[ ,.!]*gracias|no[ ,.!]*gracias|nao[ ,.!]*nao[ ,.!]*obrigad[oa]|nao[ ,.!]*obrigad[oa]|no[ ,.!]*muchas gracias)[.! ]*$/.test(s))return "opt_out";
 if(/\b(nao me (?:mande|enviem|enviar|contate|contatem)|pare de (?:mandar|enviar|me chamar)|nao quero receber|remova meu numero|no me (?:escriban|contacten|envien)|dejen de (?:escribir|enviar)|no quiero recibir)\b/.test(s)||/^(?:stop|sair|parar|cancelar mensagens|baja)[.! ]*$/.test(s))return "opt_out";
 if(/\b(numero errado|nao sou (?:eu|essa pessoa)|nao conheco (?:essa pessoa|esse aluno)|numero equivocado|no soy (?:esa persona|yo))\b/.test(s))return "wrong_number";
 if(/\b(nao reconheco|nao devo|nao tenho divida|contesto|no reconozco|no debo|no tengo deuda|disconforme)\b/.test(s))return "dispute";
 if(/\b(ja paguei|ja foi pago|ja quitei|ya pague|ya esta pagado)\b/.test(s))return "paid_claim";
 // Only explicit, standalone payment choices. No inference from questions, negations or quoted text.
 if(/^(?:(?:opcao 2[:. -]*)|(?:quero |prefiro |vou |gostaria de ))?(?:parcelar|parcelado|pagamento parcelado|negociacao parcelada|en cuotas|cuotas|pago en cuotas)[.! ]*$/.test(s))return "installments";
 if(/^(?:(?:opcao 1[:. -]*)|(?:quero |prefiro |vou |gostaria de ))?(?:a vista|pagar a vista|pagamento a vista|al contado|pago al contado|contado)[.! ]*$/.test(s))return "full_payment";
 return "other";
}
export type ImportedMessage={id:string;direction:"inbound"|"outbound";body:string;at:string;intent:ReplyIntent|null};
export function parseExistingChatMessages(raw:unknown,phone:string,now=Date.now()){
 if(!Array.isArray(raw)||raw.length>100||!/^\d{10,15}$/.test(phone))throw Error("Formato de conversa inválido.");
 const messages:ImportedMessage[]=[];
 let ignored=0;
 for(const value of raw){
  if(!value||typeof value!=="object"){ignored++;continue;}
  const m=value as Record<string,unknown>;
  const prefix=m.fromMe===true?"true_":m.fromMe===false?"false_":"";
  const expected=prefix+phone+"@c.us_";
  const body=typeof m.body==="string"?m.body.trim():"";
  const at=typeof m.timestamp==="number"?m.timestamp*1000:NaN;
  if(!prefix||typeof m.id!=="string"||!m.id.startsWith(expected)||m.id.length>300||!body||body.length>3000||m.hasMedia!==false||!Number.isFinite(at)||at>now+300000||at<now-30*86400000||(m.fromMe===false&&m.from!==phone+"@c.us")||(m.fromMe===true&&(typeof m.ack!=="number"||m.ack<1))){ignored++;continue;}
  const direction=m.fromMe?"outbound":"inbound";
  messages.push({id:m.id,direction,body,at:new Date(at).toISOString(),intent:direction==="inbound"?classifyReply(body):null});
 }
 return {messages,ignored};
}
