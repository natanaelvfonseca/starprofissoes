import {z} from "zod";
import {redactScenario,type SdrDecision} from "./sdr-intelligence.ts";
export const sdrDraftInput=z.object({jobId:z.string().uuid(),requestId:z.string().uuid(),message:z.string().trim().max(1500),reviewed:z.literal(true)}).strict();
export const sdrDraftActionLabels:Record<SdrDecision["action"],string>={reply:"Responder",followup:"Propor retorno",handoff:"Encaminhar ao consultor",close:"Encerrar contato"};
export function redactOperationalText(value:string,name:string){
 const escaped=name.trim().replace(/[.*+?^$${}()|[\]\\]/g,"\\$&");
 return redactScenario(escaped?value.replace(new RegExp(escaped,"gi"),"[nome removido]"):value);
}
export function constrainOperationalDecision(d:SdrDecision,allowedFollowup:boolean):SdrDecision{
 if(d.action==="followup"&&!allowedFollowup)return {...d,action:"reply",nextFollowupHours:null};
 return d;
}
