export const financialEvolutionName=(name:unknown):name is string=>typeof name==="string"&&/^star_fin_[a-f0-9]{8}_[a-f0-9]{16}$/.test(name);
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function evolutionRecords(v:unknown,depth=0):unknown[]{
 if(Array.isArray(v))return v;
 if(depth>5)return [];
 const x=obj(v);
 for(const k of ["records","messages","data","instances","items"]){if(x[k]!==undefined){const r=evolutionRecords(x[k],depth+1);if(r.length)return r;}}
 return [];
}
function jid(v:unknown){
 if(typeof v!=="string")return null;
 const m=/^(\d{5,24})@(s\.whatsapp\.net|c\.us|lid)$/.exec(v);
 return m?m[1]+"@"+(m[2]==="lid"?"lid":"c.us"):null;
}
function ack(v:unknown){
 const status=String(v??"").toUpperCase();
 return ({PENDING:0,SERVER_ACK:1,DELIVERY_ACK:2,READ:3,PLAYED:4} as Record<string,number>)[status]??(typeof v==="number"&&v>=0&&v<=4?v:null);
}
export function financialEvolutionMessage(raw:unknown,session:string){
 if(!financialEvolutionName(session))return null;
 const x=obj(raw),key=obj(x.key),msg=obj(x.message);
 if(typeof key.fromMe!=="boolean"||typeof key.id!=="string"||!key.id||key.id.length>200)return null;
 const chat=jid(key.remoteJid);
 if(!chat)return null;
 const alternate=jid(key.remoteJidAlt??key.participantAlt);
 const body=[msg.conversation,obj(msg.extendedTextMessage).text,obj(msg.imageMessage).caption,obj(msg.videoMessage).caption,obj(msg.documentMessage).caption].find(v=>typeof v==="string") as string|undefined;
 const hasMedia=["imageMessage","videoMessage","audioMessage","documentMessage","stickerMessage"].some(k=>!!msg[k]);
 if(!body?.trim()&&!hasMedia)return null;
 const ts=Number(x.messageTimestamp??x.timestamp);
 if(!Number.isFinite(ts)||ts<=0)return null;
 const timestamp=ts>10000000000?ts/1000:ts;
 return {event:"message.any",session,payload:{id:String(key.fromMe)+"_"+chat+"_"+key.id,fromMe:key.fromMe,from:key.fromMe?undefined:chat,to:key.fromMe?chat:undefined,timestamp,body:body??"",hasMedia,ack:ack(x.status),pushName:key.fromMe?undefined:x.pushName,_data:{key:{remoteJidAlt:alternate?.endsWith("@c.us")?alternate:undefined}}}};
}
export function financialEvolutionAck(raw:unknown,session:string){
 if(!financialEvolutionName(session))return null;
 const x=obj(raw),key=obj(x.key),chat=jid(key.remoteJid??x.remoteJid),id=key.id??x.keyId;
 const a=ack(obj(x.update).status??x.status);
 if(!chat||typeof id!=="string"||!id||id.length>200||a===null||(key.fromMe??x.fromMe)!==true)return null;
 return {event:"message.ack",session,payload:{id:"true_"+chat+"_"+id,ack:a}};
}
