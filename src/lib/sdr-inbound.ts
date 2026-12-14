import {canonicalSdrPhone} from "./sdr.ts";
import {stopDecision} from "./sdr-intelligence.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function parseSdrInbound(payload:unknown,now=Date.now()){
 const p=obj(payload);
 if(String(p.event??"").toLowerCase().replace(/_/g,".")!=="messages.upsert"||typeof p.instance!=="string")return null;
 const data=obj(p.data),key=obj(data.key),message=obj(data.message);
 if(key.fromMe!==false||typeof key.id!=="string"||!key.id.trim()||key.id.length>200)return null;
 // Never interpret a LID or group JID as a telephone. Only explicit phone JIDs.
 const match=/^(55\d{10,11})@s\.whatsapp\.net$/.exec(typeof key.remoteJid==="string"?key.remoteJid:"");
 const phone=match?canonicalSdrPhone(match[1]):null;
 if(!phone)return null;
 const raw=[message.conversation,obj(message.extendedTextMessage).text].find(x=>typeof x==="string");
 if(typeof raw!=="string"||!raw.trim()||raw.length>12000)return null;
 const timestamp=Number(data.messageTimestamp);
 const ms=timestamp>1e12?timestamp:timestamp*1000;
 if(!Number.isFinite(ms)||ms<now-7*86400000||ms>now+300000)return null;
 const decision=stopDecision(raw);
 return {instance:p.instance,id:key.id,phone,text:raw.trim().slice(0,1500),timestamp:new Date(ms).toISOString(),optOut:decision?.action==="close"};
}
