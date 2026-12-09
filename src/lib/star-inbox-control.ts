import {classifyReply} from "./star-inbound.ts";
export function isManualReplyBlocked(messages:{body:string;has_media:boolean}[]){
 return messages.some(m=>!m.has_media&&["opt_out","wrong_number"].includes(classifyReply(m.body)));
}
export function parseManualReply(body:unknown){
 if(typeof body!=="string")return null;
 const value=body.trim();
 return value.length>0&&value.length<=3000?value:null;
}
// Same per-conversation lock for manual control and automated send.
export function inboxControlLock(unit:string,session:string,chat:string){
 return "star-inbox-control:"+unit+":"+session+":"+chat;
}
