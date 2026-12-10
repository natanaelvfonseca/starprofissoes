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
 if(/\b(?:nao (?:me (?:chame|procure|mande)|quero (?:receber|mais mensagens)|tenho interesse)|pare de (?:enviar|mandar|me contatar)|remov[ae] meu numero|numero errado|descadastrar|sem interesse)\b/.test(t)||/^(?:sair|parar|stop|nao quero)[.! ]*$/.test(t))return {reply:"Entendido. Não enviaremos novas mensagens comerciais.",action:"close",interest:"low",summary:"Solicitação de encerramento ou ausência de interesse.",nextFollowupHours:null,evidence:[]};
 if(/\b(?:atendente humano|falar com (?:um humano|uma pessoa|um consultor|a secretaria)|sou menor|menor de idade)\b/.test(t))return {reply:"Entendido. Vou encaminhar sua solicitação para atendimento humano.",action:"handoff",interest:"unknown",summary:"Solicitação de atendimento humano ou situação que exige revisão.",nextFollowupHours:null,evidence:[]};
 return null;
}
export function parseSdrDecision(raw:string,allowedIds:readonly string[]):SdrDecision{
 const d=sdrDecisionSchema.parse(JSON.parse(raw));
 if(d.evidence.some(id=>!allowedIds.includes(id)))throw Error("Referência de conhecimento inválida.");
 if(/https?:\/\/|\b(?:pix|cpf|chave banc[aá]ria)\b/i.test(d.reply))throw Error("Resposta exige revisão.");
 return d;
}
