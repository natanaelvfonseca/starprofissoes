import {incomingIdentity,phoneFromJid} from "./star-contact-identity.ts";
import {createHmac,timingSafeEqual} from "node:crypto";
export function verifyInboxSignature(raw:Buffer,signature:string|null,algorithm:string|null,key:string){
 if(!key||algorithm!=="sha512"||!signature||! /^[a-f0-9]{128}$/i.test(signature))return false;
 const expected=createHmac("sha512",key).update(raw).digest();
 return timingSafeEqual(expected,Buffer.from(signature,"hex"));
}
export function parseMessageAck(value:unknown):number|null{
 return typeof value==="number"&&Number.isInteger(value)&&value>=0&&value<=4?value:null;
}
export function parseInboxAck(value:unknown){
 if(!value||typeof value!=="object")return null;
 const e=value as Record<string,unknown>;
 if(e.event!=="message.ack"||typeof e.session!=="string"||!/^star_(?:fin_)?[a-f0-9]{8}_[a-f0-9]{16}$/.test(e.session)||!e.payload||typeof e.payload!=="object")return null;
 const p=e.payload as Record<string,unknown>;
 const ack=parseMessageAck(p.ack);
 if(ack===null||typeof p.id!=="string"||p.id.length>300||!/^true_\d{5,24}@(c\.us|lid)_.+$/.test(p.id))return null;
 return {providerId:p.id,ack};
}
export function parseInboxMessage(value:unknown,now=Date.now()){
 if(!value||typeof value!=="object")return null;
 const e=value as Record<string,unknown>;
 if(!["message","message.any"].includes(String(e.event))||typeof e.session!=="string"||!/^star_(?:fin_)?[a-f0-9]{8}_[a-f0-9]{16}$/.test(e.session)||!e.payload||typeof e.payload!=="object")return null;
 const p=e.payload as Record<string,unknown>;
 if(typeof p.fromMe!=="boolean"||typeof p.id!=="string"||p.id.length>300||typeof p.timestamp!=="number"||!Number.isFinite(p.timestamp))return null;
 const match=/^(true|false)_(\d{5,24}@(c\.us|lid))_(.+)$/.exec(p.id);
 if(!match||match[1]!==String(p.fromMe))return null;
 const chatId=match[2];
 if(!p.fromMe&&p.from!==chatId)return null;
 if(p.fromMe&&e.event!=="message.any")return null;
 if(p.fromMe&&typeof p.to==="string"&&p.to&&p.to!==chatId)return null;
 const at=p.timestamp*1000;
 if(at>now+300000||at<now-86400000)return null;
 const body=typeof p.body==="string"?p.body.trim().slice(0,3000):"";
 if(!body&&p.hasMedia!==true)return null;
 // Outbound pushName belongs to the operator, not the recipient.
 const identity=p.fromMe?{phone:phoneFromJid(chatId),displayName:null}:incomingIdentity(p);
 return {...identity,session:e.session,chatId,providerId:p.id,body:body||(p.hasMedia===true?"[Anexo]":""),at:new Date(at).toISOString(),hasMedia:p.hasMedia===true,direction:p.fromMe?"outbound" as const:"inbound" as const,ack:p.fromMe?parseMessageAck(p.ack):null};
}
