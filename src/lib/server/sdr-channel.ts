import {createSdrReadCache} from "@/lib/sdr-provider-cache";
import {randomBytes} from "node:crypto";
import type {PoolClient, QueryResultRow} from "pg";
import {ensureRuntimeSchema, queryDb, withTransaction} from "@/lib/server/db";
import {requestEvolution, isEvolutionConfigured, EvolutionRequestError} from "@/lib/server/evolution-client";
import {evolutionConnectionState, evolutionQrCodeFrom} from "@/lib/evolution-connection";
import {isSdrChannelName} from "@/lib/sdr-channel";
import {ensureSdrOperations, requireUnlocked} from "@/lib/server/sdr-operations";
import {SdrError} from "@/lib/server/sdr";

type Channel = QueryResultRow & {unit_id:string; session_name:string; enabled:boolean; webhook_token:string|null; webhook_configured_at:string|null};
let schema:Promise<void>|null=null;
export function ensureSdrChannelSchema(){
  return schema ??= ensureRuntimeSchema("star-sdr-channel-v2", `
    create table if not exists app_sdr_whatsapp_connections (
      unit_id uuid primary key references app_units(id) on delete restrict,
      session_name text not null unique,
      enabled boolean not null default false,
      created_by uuid not null references app_users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    alter table app_sdr_whatsapp_connections add column if not exists webhook_token text;
    alter table app_sdr_whatsapp_connections add column if not exists webhook_configured_at timestamptz;
    create unique index if not exists app_sdr_channel_token on app_sdr_whatsapp_connections(webhook_token) where webhook_token is not null;
  `).catch(e=>{schema=null;throw e});
}
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const path=(name:string)=>encodeURIComponent(name);
const post=(url:string,body:unknown)=>requestEvolution(url,{method:"POST",body:JSON.stringify(body)});
export async function state(name:string,timeoutMs=5000){
  try{return evolutionConnectionState(await requestEvolution("/instance/connectionState/"+path(name),timeoutMs?{signal:AbortSignal.timeout(timeoutMs)}:{}))}
  catch(e){if(e instanceof EvolutionRequestError&&e.status===404)return "missing";throw e}
}
async function remotePhone(name:string){
  const data=await requestEvolution("/instance/fetchInstances?instanceName="+path(name),{signal:AbortSignal.timeout(2500)});
  const rows=Array.isArray(data)?data:Array.isArray(obj(data).instances)?obj(data).instances as unknown[]:[];
  const instance=rows.map(obj).find(x=>String(x.name??x.instanceName??obj(x.instance).instanceName??obj(x.instance).name??"")===name);
  const raw=instance?.ownerJid??instance?.owner??instance?.number??obj(instance?.instance).ownerJid;
  const number=typeof raw==="string"?raw.split("@")[0].split(":")[0].replace(/\D/g,""):"";
  return /^\d{10,15}$/.test(number)?"+"+number:null;
}
// Only the connection screen uses these short-lived, per-session read caches.
const screenStates=createSdrReadCache<Awaited<ReturnType<typeof state>>>(3000);
const screenPhones=createSdrReadCache<string|null>(60000);
function invalidateScreen(name:string){screenStates.invalidate(name);screenPhones.invalidate(name)}
async function readChannel(unit:string){
  await ensureSdrChannelSchema();
  const r=await queryDb<Channel>("select * from app_sdr_whatsapp_connections where unit_id=$1",[unit]);
  const row=r.rows[0];
  if(row&&!isSdrChannelName(row.session_name,unit))throw new SdrError("Sessão SDR inválida.",409);
  return row??null;
}
async function lock(c:PoolClient,unit:string){
  await requireUnlocked(c,unit);
  const r=await c.query("select pg_try_advisory_xact_lock(hashtext($1)) as acquired",["sdr-channel:"+unit]);
  if(!r.rows[0]?.acquired)throw new SdrError("Já existe uma operação de conexão em andamento.",409);
}
export async function assertOwned(c:PoolClient,unit:string,name:string){
  if(!isSdrChannelName(name,unit))throw new SdrError("Sessão SDR inválida.",409);
  // Do not touch instances registered by the CRM or Financeiro, even if data were misconfigured.
  for(const table of ["app_whatsapp_instances","app_star_whatsapp_connections"]){
    const exists=await c.query("select to_regclass($1) as table_name",[table]);
    if(exists.rows[0]?.table_name){
      const field=table==="app_whatsapp_instances"?"instance_name":"session_name";
      if((await c.query("select 1 from "+table+" where "+field+"=$1 limit 1",[name])).rowCount)
        throw new SdrError("A sessão está vinculada a outro módulo.",409);
    }
  }
}
export async function connectionStatus(unit:string){
  const row=await readChannel(unit);
  const base={configured:isEvolutionConfigured(),hasSession:!!row,status:"NOT_CONNECTED",connected:false,phoneNumber:null as string|null,qrReady:false,messageSendingEnabled:false,inboundEnabled:false};
  if(!row||!base.configured)return base;
  if(!row.enabled)return {...base,status:"STOPPED"};
  try{
    const current=await screenStates.read(row.session_name,()=>state(row.session_name));
    if(current==="connected")return {...base,status:"WORKING",connected:true,inboundEnabled:!!row.webhook_configured_at,phoneNumber:await screenPhones.read(row.session_name,()=>remotePhone(row.session_name)).catch(()=>null)};
    screenPhones.invalidate(row.session_name);
    return {...base,status:current==="missing"?"NOT_CONNECTED":"SCAN_QR_CODE",qrReady:current!=="missing"};
  }catch{return {...base,status:"UNAVAILABLE"}}
}
export async function startConnection(unit:string,actor:string){
  await ensureSdrOperations();await ensureSdrChannelSchema();
  if(!isEvolutionConfigured())throw new SdrError("Evolution API não configurada no servidor.",503);
  // Persist the name before any remote side effect, so retry after an uncertain response uses the same name.
  await withTransaction(async c=>{
    await lock(c,unit);
    await c.query("insert into app_sdr_whatsapp_connections(unit_id,session_name,created_by) values($1,$2,$3) on conflict(unit_id) do nothing",
      [unit,"star_sdr_"+unit.replace(/-/g,"").toLowerCase()+"_"+randomBytes(8).toString("hex"),actor]);
  });
  await withTransaction(async c=>{
    await lock(c,unit);
    const r=await c.query<Channel>("select * from app_sdr_whatsapp_connections where unit_id=$1 for update",[unit]);
    const name=r.rows[0].session_name;
    invalidateScreen(name);
    await assertOwned(c,unit,name);
    const current=await state(name);
    if(current==="missing")await post("/instance/create",{instanceName:name,token:"",qrcode:true,integration:"WHATSAPP-BAILEYS",groupsIgnore:true,rejectCall:false});
    // Reconcile the inbound webhook automatically on pairing or reconnect.
    if(current!=="connected")await requestEvolution("/instance/connect/"+path(name));
    await c.query("update app_sdr_whatsapp_connections set enabled=true,webhook_configured_at=null,updated_at=now() where unit_id=$1",[unit]);
  });
  const row=await readChannel(unit);if(row)invalidateScreen(row.session_name);
  await configureInbound(unit).catch(()=>false);
  return connectionStatus(unit);
}
export async function stopConnection(unit:string){
  await ensureSdrChannelSchema();
  await withTransaction(async c=>{
    await lock(c,unit);
    const r=await c.query<Channel>("select * from app_sdr_whatsapp_connections where unit_id=$1 for update",[unit]);
    const row=r.rows[0];if(!row)return;
    invalidateScreen(row.session_name);
    await assertOwned(c,unit,row.session_name);
    if(await state(row.session_name)!=="missing")
      await requestEvolution("/instance/logout/"+path(row.session_name),{method:"DELETE"});
    await c.query("update app_sdr_whatsapp_connections set enabled=false,webhook_configured_at=null,webhook_token=null,updated_at=now() where unit_id=$1",[unit]);
  });
  return connectionStatus(unit);
}
export async function connectionQr(unit:string){
  await ensureSdrChannelSchema();
  return withTransaction(async c=>{
    await lock(c,unit);
    const r=await c.query<Channel>("select * from app_sdr_whatsapp_connections where unit_id=$1 for update",[unit]);
    const row=r.rows[0];if(!row?.enabled)return null;
    await assertOwned(c,unit,row.session_name);
    const current=await state(row.session_name);
    if(current==="connected"||current==="missing")return null;
    const qr=evolutionQrCodeFrom(await requestEvolution("/instance/connect/"+path(row.session_name)));
    const match=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(qr??"");
    if(!match)return null;
    const bytes=Buffer.from(match[2],"base64");
    if(bytes.length<8||bytes.length>512000)return null;
    if(match[1]==="png"&&!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return null;
    if(match[1]==="jpeg"&&(bytes[0]!==255||bytes[1]!==216))return null;
    return {bytes:new Uint8Array(bytes),type:"image/"+match[1]};
  });
}

async function configureInbound(unit:string){
  await ensureSdrChannelSchema();
  // Persist the secret first, so a retry after an uncertain provider response is safe.
  await withTransaction(async c=>{
    await lock(c,unit);
    const r=await c.query<Channel>("select * from app_sdr_whatsapp_connections where unit_id=$1 for update",[unit]);
    const row=r.rows[0];
    if(!row?.enabled||row.webhook_configured_at)return;
    await assertOwned(c,unit,row.session_name);
    await c.query("update app_sdr_whatsapp_connections set webhook_token=coalesce(webhook_token,$2) where unit_id=$1",[unit,randomBytes(32).toString("hex")]);
  });
  return withTransaction(async c=>{
    await lock(c,unit);
    const r=await c.query<Channel>("select * from app_sdr_whatsapp_connections where unit_id=$1 for update",[unit]);
    const row=r.rows[0];
    if(!row?.enabled||!row.webhook_token||row.webhook_configured_at)return false;
    await assertOwned(c,unit,row.session_name);
    if(await state(row.session_name)==="missing")return false;
    const url="https://crm.starprofissoes.com.br/api/webhooks/sdr-inbound?token="+encodeURIComponent(row.webhook_token);
    await post("/webhook/set/"+path(row.session_name),{webhook:{enabled:true,url,byEvents:false,base64:false,events:["MESSAGES_UPSERT"]}});
    await c.query("update app_sdr_whatsapp_connections set webhook_configured_at=now(),updated_at=now() where unit_id=$1",[unit]);
    return true;
  });
}

export async function reconcileSdrInbound(){
  await ensureSdrOperations();await ensureSdrChannelSchema();
  if(!isEvolutionConfigured())return {pending:0,configured:0,failed:0};
  const rows=await queryDb<{unit_id:string}>(`
    select ch.unit_id from app_sdr_whatsapp_connections ch
    where ch.enabled and ch.webhook_configured_at is null
      and exists(select 1 from app_system_settings s where s.key='system_locked' and s.value='false')
      and not exists(select 1 from app_system_settings s where s.key='system_locked_unit:'||ch.unit_id::text and s.value<>'false')
    order by ch.updated_at,ch.unit_id limit 10`);
  let configured=0,failed=0;
  for(const row of rows.rows){
    try{if(await configureInbound(row.unit_id))configured++}
    catch{failed++}
  }
  return {pending:rows.rows.length,configured,failed};
}
