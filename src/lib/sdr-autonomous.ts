import type {SdrDecision} from "./sdr-intelligence.ts";
export function automaticFollowup(decision:SdrDecision,kind:string,used:number,max:number,firstFollowupHours=24){
 if(used>=max||decision.action==="close"||decision.action==="handoff")return null;
 if(decision.action==="followup")return decision.nextFollowupHours;
 // Do not repeat silence follow-ups endlessly when the agent chose to stop scheduling.
 return kind==="activation"?firstFollowupHours:null;
}
export function inSdrSendWindow(now:Date){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",hour:"numeric",hourCycle:"h23",weekday:"short"}).formatToParts(now);
 const hour=Number(parts.find(p=>p.type==="hour")?.value);
 const day=parts.find(p=>p.type==="weekday")?.value;
 return day!=="Sun"&&hour>=8&&hour<19;
}
export function confirmedProviderMessage(raw:unknown){
 const r=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
 const key=r.key&&typeof r.key==="object"?r.key as Record<string,unknown>:{};
 return typeof key.id==="string"&&key.id.trim()&&key.id.length<=200?key.id:null;
}
