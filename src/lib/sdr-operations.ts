import {z} from "zod";
export const sdrOperationInput=z.discriminatedUnion("action",[
 z.object({action:z.literal("create"),listId:z.string().uuid()}).strict(),
 z.object({action:z.literal("plan"),campaignId:z.string().uuid()}).strict(),
 z.object({action:z.literal("pause"),campaignId:z.string().uuid()}).strict(),
 z.object({action:z.literal("close"),campaignId:z.string().uuid()}).strict(),
 z.object({action:z.literal("approveBatch"),campaignId:z.string().uuid(),requestId:z.string().uuid(),permissionRef:z.string().trim().min(10).max(500),permissionConfirmed:z.literal(true),maxContacts:z.number().int().min(1).max(2000).optional()}).strict(),
 z.object({action:z.literal("approve"),campaignId:z.string().uuid(),contactId:z.string().uuid(),permissionRef:z.string().trim().min(10).max(500)}).strict(),
 z.object({action:z.literal("note"),campaignId:z.string().uuid(),contactId:z.string().uuid(),requestId:z.string().uuid(),note:z.string().trim().min(1).max(1500)}).strict(),
 z.object({action:z.literal("record"),campaignId:z.string().uuid(),contactId:z.string().uuid(),requestId:z.string().uuid(),outcome:z.enum(["contacted","conversation","qualified","closed"]),note:z.string().trim().min(3).max(1500),followupHours:z.number().int().min(1).max(168).nullable()}).strict(),
 z.object({action:z.literal("suppress"),campaignId:z.string().uuid(),contactId:z.string().uuid(),reason:z.string().trim().min(3).max(500)}).strict(),
 z.object({action:z.literal("pauseContact"),campaignId:z.string().uuid(),contactId:z.string().uuid()}).strict(),
 z.object({action:z.literal("resumeContact"),campaignId:z.string().uuid(),contactId:z.string().uuid()}).strict(),
 z.object({action:z.literal("retryJob"),campaignId:z.string().uuid(),contactId:z.string().uuid(),jobId:z.string().uuid(),requestId:z.string().uuid()}).strict(),
 z.object({action:z.literal("resolveDispatch"),campaignId:z.string().uuid(),contactId:z.string().uuid(),jobId:z.string().uuid(),requestId:z.string().uuid(),resolution:z.enum(["verified_sent","verified_not_sent"]),verified:z.literal(true)}).strict(),
 z.object({action:z.literal("tick"),campaignId:z.string().uuid()}).strict(),
]);
export type SdrOperation=z.infer<typeof sdrOperationInput>;
export const SDR_CAMPAIGN_LABELS:Record<string,string>={draft:"Rascunho",planning:"Ativa / em preparação",paused:"Pausada",closed:"Encerrada"};
export const SDR_JOB_LABELS:Record<string,string>={queued:"Agendado",review:"Aguardando revisão",done:"Atendimento registrado",cancelled:"Cancelado"};
export function mayScheduleFollowup(input:{outcome:string;scheduled:number;max:number;hours:number|null}){
 if(input.hours===null)return true;
 return ["contacted","conversation"].includes(input.outcome)&&input.scheduled<input.max&&Number.isInteger(input.hours)&&input.hours>=1&&input.hours<=168;
}
export function nextOperationalState(outcome:string,followupHours:number|null){
 if(followupHours!==null)return "followup";
 return outcome;
}

export type SdrResumeResult={resume?:string;kind?:string;dueAt?:string;campaignRunning?:boolean};
export function sdrResumeNotice(r:SdrResumeResult){
 const suffix=r.campaignRunning===false?" A campanha precisa estar iniciada para executar.":"";
 if(r.resume==="scheduled"||r.resume==="existing"){
  const when=r.dueAt?new Date(r.dueAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}):"";
  return "IA retomada. "+(r.kind==="inbound"?"Resposta recebida na fila.":r.kind==="followup"?"Follow-up "+(when?"agendado para "+when:"na fila")+".":"Abordagem inicial na fila.")+suffix;
 }
 if(r.resume==="limit")return "IA retomada para novas respostas. Limite de follow-ups atingido."+suffix;
 if(r.resume==="class_date")return "IA retomada para novas respostas. Sem retorno automático antes da data da turma."+suffix;
 if(r.resume==="idle")return "IA retomada. Aguardando nova resposta do contato."+suffix;
 return "IA já está habilitada neste contato.";
}
