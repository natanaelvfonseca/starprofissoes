import {canonicalSdrPhone} from "./sdr.ts";
import {stopDecision} from "./sdr-intelligence.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
// Evolution may report a Brazilian mobile number in its historic pre-ninth-digit
// form. Normalize only explicit PN JIDs, never opaque LIDs or groups.
function phoneFromSdrJid(value:unknown){
 const m=/^(55[1-9][0-9](?:[2-9][0-9]{7}|9[0-9]{8}))@s\.whatsapp\.net$/.exec(typeof value==="string"?value:"");
 if(!m)return null;
 const digits=m[1];
 const phone=digits.length===12&&/[6-9]/.test(digits[4])?digits.slice(0,4)+"9"+digits.slice(4):digits;
 return canonicalSdrPhone(phone);
}
export function sdrPhoneFromMessageKey(key:Record<string,unknown>){
 const direct=phoneFromSdrJid(key.remoteJid),alternate=phoneFromSdrJid(key.remoteJidAlt);
 if(direct)return alternate&&alternate!==direct?null:direct;
 // A LID is not a phone; only accept the explicit PN alternate supplied by
 // the authenticated provider, and reject all group/broadcast JIDs.
 if(typeof key.remoteJid==="string"&&/^\d{5,24}@lid$/.test(key.remoteJid))return alternate;
 return null;
}
export function parseSdrInbound(payload:unknown,now=Date.now()){
 const p=obj(payload);
 if(String(p.event??"").toLowerCase().replace(/_/g,".")!=="messages.upsert"||typeof p.instance!=="string")return null;
 const data=obj(p.data),key=obj(data.key),outer=obj(data.message);
 const message=outer.documentWithCaptionMessage?obj(obj(outer.documentWithCaptionMessage).message):outer;
 if(key.fromMe!==false||typeof key.id!=="string"||!key.id.trim()||key.id.length>200)return null;
 const phone=sdrPhoneFromMessageKey(key);
 if(!phone)return null;
 const raw=[message.conversation,obj(message.extendedTextMessage).text].find(x=>typeof x==="string");
 const media=typeof raw==="string"?null:([
 ["audio",message.audioMessage],["image",message.imageMessage],["document",message.documentMessage],["video",message.videoMessage],["sticker",message.stickerMessage]
 ] as const).find(([,v])=>v&&typeof v==="object");
 const mediaType=media?.[0]??null,attachment=obj(media?.[1]);
 const caption=typeof attachment.caption==="string"?attachment.caption.trim().slice(0,1500):"";
 if(!mediaType&&(typeof raw!=="string"||!raw.trim()||raw.length>12000))return null;
 const text=typeof raw==="string"?raw.trim().slice(0,1500):caption;
 const mime=typeof attachment.mimetype==="string"?attachment.mimetype.slice(0,100):"";
 const declared=Number(attachment.fileLength??0);
 const bytes=Number.isSafeInteger(declared)&&declared>0?declared:null;
 const timestamp=Number(data.messageTimestamp);
 const ms=timestamp>1e12?timestamp:timestamp*1000;
 if(!Number.isFinite(ms)||ms<now-7*86400000||ms>now+300000)return null;
 const decision=stopDecision(text);
 return {instance:p.instance,id:key.id,phone,text:mediaType?(text||"[Arquivo recebido]"):text,timestamp:new Date(ms).toISOString(),optOut:decision?.action==="close",mediaType,mime,bytes,remoteJid:key.remoteJid as string};
}
