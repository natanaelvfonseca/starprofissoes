import { classifyReply } from "./star-inbound.ts";
export const CAEZ_FIRST_MESSAGE="Olá! Sou a assistente virtual da Star Profissões. Estou entrando em contato sobre um assunto administrativo da escola. Tudo bem? Se preferir não receber mensagens por aqui, é só me avisar.";
export function brazilFinancialPhone(value:unknown):string|null {
 if(typeof value!=="string"||!/^\+?[0-9 ().-]+$/.test(value.trim()))return null;
 const digits=value.replace(/\D/g,"");
 const full=digits.length===10||digits.length===11?"55"+digits:digits;
 return /^55[1-9][0-9](?:[2-5][0-9]{7}|9[0-9]{8})$/.test(full)?full:null;
}
export function caezStopOrReview(text:string,hasMedia=false){
 if(hasMedia)return "handoff";
 const intent=classifyReply(text);
 if(intent==="opt_out"||intent==="wrong_number")return "stop";
 if(intent==="dispute"||intent==="paid_claim")return "handoff";
 const normalized=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
 if(/^(nao|nao quero|nao tenho interesse|sem interesse|dispenso|deixe pra la)[.! ]*$/.test(normalized)||/\b(nao quero conversar|nao me procure|nao me chame|pare de cobrar|nao me interessa|nao quero falar)\b/.test(normalized))return "stop";
 if(/\b(advogad[oa]|atendente humano|falar com (?:uma pessoa|humano|secretaria)|menor de idade|sou menor|reclamacao)\b/.test(normalized))return "handoff";
 return null;
}
export function asksBalance(text:string){
 const t=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 return /\b(quanto (?:eu )?(?:devo|estou devendo|e o valor)|qual (?:e )?o (?:valor|saldo)|valor total|saldo devedor|total (?:da divida|em aberto|vencido)|valor (?:da divida|em aberto|vencido))\b/.test(t);
}
