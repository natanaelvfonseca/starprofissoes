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


// A history match must identify exactly one outgoing message, with the same
// recipient, exact content and timestamp at or after the current attempt.
export function confirmedHistoryMessage(raw:unknown,phone:string,body:string,sinceMs:number,nowMs=Date.now()){
 const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
 function records(v:unknown,depth=0):unknown[]{
  if(Array.isArray(v))return v;
  if(depth>4)return [];
  const r=obj(v);
  for(const k of ["records","messages","data","items"]){if(r[k]!==undefined){const xs=records(r[k],depth+1);if(xs.length)return xs}}
  return [];
 }
 const ids=new Set<string>();
 for(const item of records(raw)){
  const r=obj(item),key=obj(r.key),message=obj(r.message);
  const time=typeof r.messageTimestamp==="number"||typeof r.messageTimestamp==="string"?Number(r.messageTimestamp):NaN;
  const ms=time<1e12?time*1000:time;
  const text=message.conversation??obj(message.extendedTextMessage).text;
  const id=confirmedProviderMessage(r);
  if(id&&key.fromMe===true&&key.remoteJid===phone+"@s.whatsapp.net"&&text===body&&Number.isFinite(ms)&&ms>=Math.floor(sinceMs/1000)*1000&&ms<=nowMs+5000)ids.add(id);
 }
 return ids.size===1?[...ids][0]:null;
}
