import { randomBytes } from "node:crypto";
import type { QueryResultRow } from "pg";
import { ensureRuntimeSchema, queryDb, withTransaction } from "@/lib/server/db";
import { requestEvolution, isEvolutionConfigured, EvolutionRequestError } from "@/lib/server/evolution-client";
import { evolutionConnectionState, evolutionQrCodeFrom } from "@/lib/evolution-connection";
import { financialEvolutionMessage, evolutionRecords, financialEvolutionName } from "@/lib/star-evolution-events";

type ChannelRow = QueryResultRow & {unit_id:string;session_name:string;state:string;started_at:string|null;created_at:string};
let schemaReady: Promise<void> | null = null;

export function ensureStarWhatsappSchema() {
  schemaReady ??= ensureRuntimeSchema("star-whatsapp-qr-v1", `
    create table if not exists app_star_whatsapp_connections (
      unit_id uuid primary key references app_units(id) on delete restrict,
      session_name text not null unique,
      state text not null default 'new' check (state in ('new','starting','ready','stopped','error')),
      started_at timestamptz,
      created_by uuid not null references app_users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  `).catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}


const record=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const path=(name:string)=>encodeURIComponent(name);
const post=(url:string,body:unknown)=>requestEvolution(url,{method:"POST",body:JSON.stringify(body)});
async function readChannel(unitId:string){
 const r=await queryDb<ChannelRow>("select * from app_star_whatsapp_connections where unit_id=$1",[unitId]);
 return r.rows[0]??null;
}
async function assertFinancial(name:string){
 if(!financialEvolutionName(name))throw Error("Instância financeira inválida.");
 const collision=await queryDb("select 1 from app_whatsapp_instances where instance_name=$1 limit 1",[name]);
 if(collision.rowCount)throw Error("Instância pertence ao CRM comercial.");
}
async function state(name:string){
 await assertFinancial(name);
 try{return evolutionConnectionState(await requestEvolution("/instance/connectionState/"+path(name)));}
 catch(e){if(e instanceof EvolutionRequestError&&e.status===404)return "missing";throw e;}
}
async function remoteInfo(name:string){
 let raw:unknown;
 try{raw=await requestEvolution("/instance/fetchInstances?instanceName="+path(name));}
 catch(e){if(e instanceof EvolutionRequestError&&e.status===404)return null;throw e;}
 const list=Array.isArray(raw)?raw:Array.isArray(record(raw).instances)?record(raw).instances as unknown[]:null;
 if(!list)throw Error("Resposta de instâncias não reconhecida.");
 return list.map(record).find(x=>String(x.name??x.instanceName??record(x.instance).instanceName??record(x.instance).name??"")===name)??null;
}
function phoneInfo(x:Record<string,unknown>|null){
 const raw=x?.ownerJid??x?.owner??x?.number??record(x?.instance).ownerJid;
 const n=typeof raw==="string"?raw.split("@")[0].split(":")[0].replace(/\D/g,""):"";
 return /^\d{10,15}$/.test(n)?"+"+n:null;
}
export async function connectionStatus(unitId:string){
 await ensureStarWhatsappSchema();
 const channel=await readChannel(unitId);
 const base={configured:isEvolutionConfigured(),hasSession:!!channel,status:"NOT_CONNECTED",connected:false,phoneNumber:null as string|null,qrReady:false,messageSendingEnabled:false};
 if(!channel||!base.configured)return base;
 if(!financialEvolutionName(channel.session_name))return {...base,status:"CONFIGURATION_ERROR"};
 if(channel.state==="stopped")return {...base,status:"STOPPED"};
 if(channel.state==="error")return {...base,status:"FAILED"};
 if(channel.state==="starting")return {...base,status:"STARTING"};
 try{
 const current=await state(channel.session_name);
 if(current==="connected"){
  const info=await remoteInfo(channel.session_name).catch(()=>null);
  return {...base,status:"WORKING",connected:true,phoneNumber:phoneInfo(info)};
 }
 return {...base,status:current==="missing"?"NOT_CONNECTED":"SCAN_QR_CODE",qrReady:current!=="missing"};
 }catch{return {...base,status:"UNAVAILABLE"};}
}
export async function startConnection(unitId:string,userId:string){
 await ensureStarWhatsappSchema();
 if(!isEvolutionConfigured())throw Error("A Evolution API da Star não está configurada.");
 const name=await withTransaction(async c=>{
  await c.query("select pg_advisory_xact_lock(hashtext($1))",["star_fin_evolution_"+unitId]);
  await c.query("insert into app_star_whatsapp_connections(unit_id,session_name,state,created_by) values($1,$2,'new',$3) on conflict(unit_id) do nothing",[unitId,"star_fin_"+unitId.replace(/-/g,"").slice(0,8)+"_"+randomBytes(8).toString("hex"),userId]);
  const r=await c.query<ChannelRow>("update app_star_whatsapp_connections set state='starting',started_at=now(),updated_at=now() where unit_id=$1 and (state<>'starting' or started_at<now()-interval '90 seconds') returning *",[unitId]);
  if(!r.rowCount)throw Error("A conexão já está sendo preparada.");
  return r.rows[0].session_name;
 });
 try{
  await assertFinancial(name);
  const current=await state(name);
  if(current==="missing")await post("/instance/create",{instanceName:name,token:"",qrcode:true,integration:"WHATSAPP-BAILEYS",rejectCall:false,groupsIgnore:true});
  await post("/settings/set/"+path(name),{groupsIgnore:true,rejectCall:false,alwaysOnline:false,readMessages:false,readStatus:false}).catch(()=>null);
  await queryDb("update app_star_whatsapp_connections set state='ready',started_at=null,updated_at=now() where unit_id=$1 and session_name=$2",[unitId,name]);
  // Separate webhook, never the commercial lead intake.
  const {enableInbox}=await import("@/lib/server/star-received-inbox");
  await enableInbox(unitId);
  if(await state(name)!=="connected")await requestEvolution("/instance/connect/"+path(name));
 }catch(e){
  await queryDb("update app_star_whatsapp_connections set state='error',started_at=null,updated_at=now() where unit_id=$1 and session_name=$2",[unitId,name]).catch(()=>undefined);
  throw Error("Não foi possível preparar o WhatsApp financeiro na Evolution API. Verifique o serviço e tente novamente.");
 }
 return connectionStatus(unitId);
}
export async function stopConnection(unitId:string){
 await ensureStarWhatsappSchema();
 const c=await readChannel(unitId);
 if(!c)return connectionStatus(unitId);
 await assertFinancial(c.session_name);
 if(await state(c.session_name)!=="missing"){
  await requestEvolution("/instance/logout/"+path(c.session_name),{method:"DELETE"});
 }
 await queryDb("update app_star_whatsapp_connections set state='stopped',started_at=null,updated_at=now() where unit_id=$1 and session_name=$2",[unitId,c.session_name]);
 return connectionStatus(unitId);
}
export async function connectionQr(unitId:string){
 await ensureStarWhatsappSchema();
 const c=await readChannel(unitId);
 if(!c||c.state!=="ready"||!financialEvolutionName(c.session_name))return null;
 if(await state(c.session_name)==="connected")return null;
 const qr=evolutionQrCodeFrom(await requestEvolution("/instance/connect/"+path(c.session_name)));
 const match=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(qr??"");
 if(!match)return null;
 const bytes=Buffer.from(match[2],"base64");
 if(bytes.length<8||bytes.length>512000)return null;
 if(match[1]==="png"&&!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return null;
 if(match[1]==="jpeg"&&(bytes[0]!==255||bytes[1]!==216))return null;
 return {bytes:new Uint8Array(bytes),type:"image/"+match[1]};
}
export async function configureReceivedWebhook(unitId:string,name:string,key:string){
 const c=await readChannel(unitId);
 if(!c||c.session_name!==name||c.state!=="ready")throw Error("Canal inválido.");
 await assertFinancial(name);
 const url="https://crm.starprofissoes.com.br/api/webhooks/star-inbox?token="+encodeURIComponent(key);
 await post("/webhook/set/"+path(name),{webhook:{enabled:true,url,byEvents:false,base64:false,events:["MESSAGES_UPSERT","MESSAGES_UPDATE","SEND_MESSAGE","CONNECTION_UPDATE"]}});
}
async function connectedChannel(unitId:string,session?:string){
 await ensureStarWhatsappSchema();
 const c=await readChannel(unitId);
 if(!c||c.state!=="ready"||(session&&c.session_name!==session)||await state(c.session_name)!=="connected")throw Error("Canal financeiro indisponível.");
 return c;
}
export async function readExistingFinancialChat(unitId:string,phone:string){
 if(!/^\d{10,15}$/.test(phone))throw Error("Telefone não confirmado.");
 const c=await connectedChannel(unitId);
 const raw=await post("/chat/findMessages/"+path(c.session_name),{where:{key:{remoteJid:phone+"@s.whatsapp.net"}},limit:100,offset:0,sort:{messageTimestamp:"desc"}});
 const messages=evolutionRecords(raw).slice(0,100).map(v=>financialEvolutionMessage(v,c.session_name)).filter(x=>x&&x.payload.id.includes("_"+phone+"@c.us_")).map(x=>x!.payload);
 return {session:c.session_name,messages};
}
export async function readInboxContact(unitId:string,session:string,chat:string){
 await connectedChannel(unitId,session);
 if(!/^\d{5,24}@(c\.us|lid)$/.test(chat))return null;
 // Never infer a phone from a LID. Display name and verified phone come from the webhook.
 return {phoneJid:chat.endsWith("@c.us")?chat:null,displayName:null,avatarUrl:null};
}
export async function replyToStarPilot(unitId:string,session:string,chat:string,body:string){
 await connectedChannel(unitId,session);
 if(!/^\d{10,15}@c\.us$/.test(chat))throw Error("Conversa inválida.");
 const number=chat.split("@")[0];
 const json=await post("/message/sendText/"+path(session),process.env.EVOLUTION_TEXT_PAYLOAD_MODE==="legacy"?{number,textMessage:{text:body}}:{number,text:body});
 return {response:{ok:true},json};
}
