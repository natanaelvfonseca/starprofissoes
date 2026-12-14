import {z} from "zod";
export const SDR_DEFAULT_INSTRUCTIONS="Atue como SDR virtual da Star Profissões. Identifique a necessidade do interessado, explique o curso com informações verificadas, confirme o interesse na turma e proponha atendimento com um consultor quando houver intenção de matrícula. Faça uma pergunta por vez.";
export const sdrAgentInput=z.object({name:z.string().trim().min(2).max(100),instructions:z.string().trim().min(10).max(10000),maxFollowups:z.number().int().min(0).max(3)}).strict();
export const sdrDecisionSchema=z.object({
 reply:z.string().trim().min(1).max(1500),action:z.enum(["reply","followup","handoff","close"]),
 interest:z.enum(["unknown","low","medium","high"]),summary:z.string().trim().max(1500),
 nextFollowupHours:z.number().int().min(1).max(168).nullable(),
 evidence:z.array(z.string().uuid()).max(8)
}).strict().superRefine((d,ctx)=>{
 if((d.action==="followup")!==(d.nextFollowupHours!==null))ctx.addIssue({code:"custom",message:"Prazo incompatível com ação."});
});
export type SdrDecision=z.infer<typeof sdrDecisionSchema>;
export function redactScenario(value:string){
 return value.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi,"[email removido]").replace(/(?:\+?\d[\d ().-]{7,}\d)/g,"[dado numérico removido]").slice(0,1500);
}
export function stopDecision(text:string):SdrDecision|null{
 const t=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
 const explicitOptOut=/\b(?:nao (?:me (?:chame|procure|contate|mande (?:mais )?mensagens|envie (?:mais )?mensagens)|quero (?:mais mensagens|receber (?:mais )?mensagens)|quero mais receber mensagens|mandem mais mensagens|enviem mais mensagens)|pare de (?:enviar|mandar) (?:mensagens|whatsapp)|pare de me contatar|remov[ae] meu numero|numero errado|descadastrar)\b/.test(t);
 const refusal=/^(?:nao tenho interesse(?: (?:no|nesse|neste) curso)?|sem interesse|nao quero|sair|parar|stop)(?:[\s.,!;]*(?:obrigad[oa]|valeu|por favor))?[\s.!]*$/.test(t);
 if(explicitOptOut||refusal)return {reply:"Entendido. Não enviaremos novas mensagens comerciais.",action:"close",interest:"low",summary:"Solicitação de encerramento ou ausência de interesse.",nextFollowupHours:null,evidence:[]};
 const minor=/\b(?:sou de menor|sou menor|menor de idade)\b/.test(t)||/\b(?:tenho|estou com|vou fazer|vou completar) (?:[0-9]|1[0-7]) anos\b(?!\s+de\s)/.test(t);
 if(minor||/\b(?:atendente humano|falar com (?:um humano|uma pessoa|um consultor|a secretaria))\b/.test(t))return {reply:"Entendido. Vou encaminhar sua solicitação para atendimento humano.",action:"handoff",interest:"unknown",summary:"Solicitação de atendimento humano ou situação que exige revisão.",nextFollowupHours:null,evidence:[]};
 return null;
}
export function parseSdrDecision(raw:string,allowedIds:readonly string[]):SdrDecision{
 const d=sdrDecisionSchema.parse(JSON.parse(raw));
 if(d.evidence.some(id=>!allowedIds.includes(id)))throw Error("Referência de conhecimento inválida.");
 if(/https?:\/\/|\b(?:pix|cpf|chave banc[aá]ria)\b/i.test(d.reply))throw Error("Resposta exige revisão.");
 return d;
}

// The model may give a valid delay with "reply" instead of "followup". Preserve
// the explicit scheduling intent; the executor still checks cap and class date.
// Keep the strict public parser: malformed, unknown or out-of-range values fail.
export function parseSdrProviderDecision(raw:string,allowedIds:readonly string[]):SdrDecision{
 const d=JSON.parse(raw);
 if(d&&typeof d==="object"&&d.action==="reply"&&Number.isInteger(d.nextFollowupHours)&&d.nextFollowupHours>=1&&d.nextFollowupHours<=168){
  d.action="followup";
 }
 return parseSdrDecision(JSON.stringify(d),allowedIds);
}
