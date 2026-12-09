// Ported from Growup: lib/waha/ingest.ts and lib/contacts/rotulo-do-contato.ts.
// A LID is an opaque WhatsApp identifier, never a telephone number.
export function phoneFromJid(value:unknown):string|null {
 if(typeof value!=="string"||value.length>64)return null;
 const match=/^([1-9]\d{7,14})@(c\.us|s\.whatsapp\.net)$/.exec(value);
 return match?"+"+match[1]:null;
}
export function presentableName(value:unknown):string|null{
 if(typeof value!=="string")return null;
 const v=value.trim().slice(0,120);
 if(!v||/@(lid|c\.us|s\.whatsapp\.net|g\.us)\b/i.test(v)||/^contato\s+\d+$/i.test(v)||/^\d{9,}$/.test(v))return null;
 return v;
}
export function incomingIdentity(p:Record<string,unknown>){
 const data=p._data&&typeof p._data==="object"?p._data as Record<string,unknown>:{};
 const key=data.key&&typeof data.key==="object"?data.key as Record<string,unknown>:{};
 return {phone:phoneFromJid(p.from)??(typeof p.from==="string"&&p.from.endsWith("@lid")?phoneFromJid(key.remoteJidAlt):null),
 displayName:presentableName(data.notifyName)??presentableName(data.pushName)??presentableName(p.pushName)};
}
export function contactLabel(contact:{display_name?:string|null;phone?:string|null}){
 return presentableName(contact.display_name)??contact.phone??"Contato sem nome";
}
export function initials(name:string){return name.trim().split(/\s+/).slice(0,2).map(p=>p[0]??"").join("").toUpperCase();}
export function avatarCdnUrl(value:unknown):URL|null{
 if(typeof value!=="string"||value.length>4096)return null;
 try{const url=new URL(value);if(url.protocol!=="https:"||url.username||url.password||url.port||!(url.hostname==="pps.whatsapp.net"||url.hostname.endsWith(".whatsapp.net")))return null;return url;}catch{return null;}
}
