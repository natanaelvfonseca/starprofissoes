import {financialEvolutionName,financialEvolutionMessage,financialEvolutionAck} from "@/lib/star-evolution-events";
import {negotiationGuidance} from "@/lib/star-negotiation";
import {employeePolicy} from "@/lib/server/star-financial-employee";
import {exactFinancialPhone,matchFinancialPhone,type FinancialContext} from "@/lib/star-inbox-financial-context";
import {financialWorkspaceDetail,listFinancialWorkspace} from "@/lib/server/star-financial-workspace";
import {avatarCdnUrl,phoneFromJid,presentableName} from "@/lib/star-contact-identity";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {ensureRuntimeSchema,queryDb} from "@/lib/server/db";
import {ensureStarWhatsappSchema,configureReceivedWebhook,readInboxContact} from "@/lib/server/star-evolution";
import {parseInboxMessage,parseInboxAck} from "@/lib/star-received-inbox";
let schema:Promise<void>|undefined;
export function ensureInbox(){
 return schema??=ensureStarWhatsappSchema().then(()=>ensureRuntimeSchema("star-received-inbox-v3",`
 create table if not exists app_star_inbox_hooks(
 unit_id uuid primary key references app_units(id),session_name text not null unique,
 signing_key text not null,configured_at timestamptz,updated_at timestamptz not null default now());
 create table if not exists app_star_inbox_messages(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),
 session_name text not null,chat_id text not null,provider_id text not null,body text not null,
 message_at timestamptz not null,has_media boolean not null default false,
 received_at timestamptz not null default now(),unique(session_name,provider_id));
 create table if not exists app_star_inbox_contacts(
 unit_id uuid not null references app_units(id),session_name text not null,chat_id text not null,
 phone text,display_name text,avatar bytea,avatar_type text,checked_at timestamptz,
 primary key(unit_id,session_name,chat_id));
 alter table app_star_inbox_messages add column if not exists direction text not null default 'inbound' check(direction in ('inbound','outbound'));
 alter table app_star_inbox_messages add column if not exists ack integer check(ack between 0 and 4);
 create table if not exists app_star_inbox_acks(
 session_name text not null,provider_id text not null,ack integer not null check(ack between 0 and 4),
 primary key(session_name,provider_id));
 create or replace view app_star_inbox_conversation_messages as
 select m.*,case when m.chat_id ~ '^[1-9][0-9]{7,14}@c.us$' then m.chat_id
 when m.chat_id like '%@lid' and c.phone ~ '^[+][1-9][0-9]{7,14}$' then substring(c.phone from 2)||'@c.us'
 else m.chat_id end as conversation_id
 from app_star_inbox_messages m left join app_star_inbox_contacts c on c.unit_id=m.unit_id and c.session_name=m.session_name and c.chat_id=m.chat_id;
 create index if not exists app_star_inbox_messages_unit_chat on app_star_inbox_messages(unit_id,chat_id,message_at desc);
 `)).catch(e=>{schema=undefined;throw e;});
}
export async function enableInbox(unitId:string){
 await ensureInbox();
 const r=await queryDb<{session_name:string;signing_key:string}>(`insert into app_star_inbox_hooks(unit_id,session_name,signing_key)
 select unit_id,session_name,$2 from app_star_whatsapp_connections where unit_id=$1 and state='ready'
 on conflict(unit_id) do update set session_name=excluded.session_name,
 signing_key=case when app_star_inbox_hooks.session_name=excluded.session_name then app_star_inbox_hooks.signing_key else excluded.signing_key end,
 configured_at=null,updated_at=now() returning session_name,signing_key`,[unitId,randomBytes(32).toString("hex")]);
 if(!r.rowCount)throw Error("Conecte o WhatsApp antes de ativar a caixa de entrada.");
 const hook=r.rows[0];
 await configureReceivedWebhook(unitId,hook.session_name,hook.signing_key);
 await queryDb("update app_star_inbox_hooks set configured_at=now() where unit_id=$1 and session_name=$2",[unitId,hook.session_name]);
}
export async function receiveEvolutionFinancialInbox(raw:Buffer,token:string|null){
 if(!token||! /^[a-f0-9]{64}$/.test(token))return 401;
 let root:Record<string,unknown>;try{const parsed=JSON.parse(raw.toString("utf8"));if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return 400;root=parsed;}catch{return 400;}
 const session=root.instance??root.instanceName;
 if(!financialEvolutionName(session))return 401;
 await ensureInbox();
 const r=await queryDb<{signing_key:string}>(`select h.signing_key from app_star_inbox_hooks h join app_star_whatsapp_connections w on w.unit_id=h.unit_id and w.session_name=h.session_name where h.session_name=$1 and w.state='ready'`,[session]);
 const key=r.rows[0]?.signing_key;
 if(!key||key.length!==token.length||!timingSafeEqual(Buffer.from(key),Buffer.from(token)))return 401;
 const event=String(root.event??"").toLowerCase().replace(/_/g,".");
 const data=Array.isArray(root.data)?root.data:[root.data];
 for(const item of data.slice(0,100)){
  const value=event==="messages.update"?financialEvolutionAck(item,session):["messages.upsert","send.message"].includes(event)?financialEvolutionMessage(item,session):null;
  if(value)await storeFinancialEvent(session,value);
 }
 return 204;
}
async function storeFinancialEvent(session:string,value:unknown){
 const receipt=parseInboxAck(value);
 if(receipt){
  await queryDb(`insert into app_star_inbox_acks(session_name,provider_id,ack) values($1,$2,$3)
  on conflict(session_name,provider_id) do update set ack=greatest(app_star_inbox_acks.ack,excluded.ack)`,[session,receipt.providerId,receipt.ack]);
  return 204;
 }
 const m=parseInboxMessage(value);
 if(!m)return 204;
 await queryDb(`with accepted as (
 insert into app_star_inbox_messages(unit_id,session_name,chat_id,provider_id,body,message_at,has_media,direction,ack)
 select h.unit_id,h.session_name,$2,$3,$4,$5,$6,$9,$10 from app_star_inbox_hooks h join app_star_whatsapp_connections w on w.unit_id=h.unit_id and w.session_name=h.session_name where h.session_name=$1 and w.state='ready'
 on conflict(session_name,provider_id) do nothing returning unit_id,session_name,chat_id)
 insert into app_star_inbox_contacts(unit_id,session_name,chat_id,phone,display_name)
 select unit_id,session_name,chat_id,$7,$8 from accepted
 on conflict(unit_id,session_name,chat_id) do update set
 phone=coalesce(app_star_inbox_contacts.phone,excluded.phone),
 display_name=coalesce(excluded.display_name,app_star_inbox_contacts.display_name)`,[session,m.chatId,m.providerId,m.body,m.at,m.hasMedia,m.phone,m.displayName,m.direction,m.ack]);
 return 204;
}
// Adapted from Growup contact-avatar worker: cache image bytes, not expiring CDN URLs.
async function loadAvatar(value:unknown){
 const url=avatarCdnUrl(value);if(!url)return null;
 try{
  const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(6000)});
  const type=r.headers.get("content-type")?.split(";")[0]??"";
  if(!r.ok||!["image/jpeg","image/png","image/webp"].includes(type)||Number(r.headers.get("content-length")??0)>512000||!r.body)return null;
  const reader=r.body.getReader();const chunks:Buffer[]=[];let size=0;
  try{while(true){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>512000){await reader.cancel();return null;}chunks.push(Buffer.from(n.value));}}finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks);
  if(!bytes.length)return null;
  if(type==="image/jpeg"&&!(bytes[0]===255&&bytes[1]===216))return null;
  if(type==="image/png"&&!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return null;
  if(type==="image/webp"&&(bytes.toString("ascii",0,4)!=="RIFF"||bytes.toString("ascii",8,12)!=="WEBP"))return null;
  return {bytes,type};
 }catch{return null;}
}
export async function refreshInboxContact(unitId:string,chat:string){
 await ensureInbox();
 const claim=await queryDb<{session_name:string}>(`insert into app_star_inbox_contacts(unit_id,session_name,chat_id,phone,checked_at)
 select w.unit_id,w.session_name,$2,$3,now() from app_star_whatsapp_connections w
 where w.unit_id=$1 and w.state<>'stopped' and exists(select 1 from app_star_inbox_conversation_messages m where m.unit_id=w.unit_id and m.session_name=w.session_name and m.conversation_id=$2)
 on conflict(unit_id,session_name,chat_id) do update set checked_at=now()
 where app_star_inbox_contacts.checked_at is null or app_star_inbox_contacts.checked_at<now()-interval '10 minutes'
 returning session_name`,[unitId,chat,phoneFromJid(chat)]);
 if(!claim.rowCount)return;
 const session=claim.rows[0].session_name;
 const data=await readInboxContact(unitId,session,chat).catch(()=>null);
 if(!data)return;
 const avatar=await loadAvatar(data.avatarUrl);
 await queryDb(`update app_star_inbox_contacts set phone=coalesce(phone,$4),display_name=coalesce(display_name,$5),avatar=coalesce($6,avatar),avatar_type=coalesce($7,avatar_type)
 where unit_id=$1 and session_name=$2 and chat_id=$3`,[unitId,session,chat,phoneFromJid(data.phoneJid),presentableName(data.displayName),avatar?.bytes??null,avatar?.type??null]);
}
export async function inboxAvatar(unitId:string,chat:string){
 await ensureInbox();
 const r=await queryDb<{avatar:Buffer;avatar_type:string}>(`select c.avatar,c.avatar_type from app_star_inbox_contacts c join app_star_whatsapp_connections w on w.unit_id=c.unit_id and w.session_name=c.session_name where c.unit_id=$1 and (c.chat_id=$2 or (c.chat_id like '%@lid' and c.phone='+'||split_part($2,'@',1) and $2 like '%@c.us')) and c.avatar is not null order by (c.chat_id=$2) desc limit 1`,[unitId,chat]);
 return r.rows[0]??null;
}
export async function listReceivedInbox(unitId:string,chat:string|null){
 await ensureInbox();
 const configured=await queryDb("select h.configured_at from app_star_inbox_hooks h join app_star_whatsapp_connections w on w.unit_id=h.unit_id and w.session_name=h.session_name where h.unit_id=$1",[unitId]);
 const threads=await queryDb(`select distinct on (m.conversation_id) m.conversation_id as chat_id,m.body,m.message_at::text,
 coalesce(c.display_name,raw.display_name) as display_name,coalesce(c.phone,raw.phone,case when m.conversation_id ~ '^[1-9][0-9]{7,14}@c.us$' then '+'||split_part(m.conversation_id,'@',1) end) as phone,
 (c.avatar is not null or raw.avatar is not null) as has_avatar
 from app_star_inbox_conversation_messages m join app_star_whatsapp_connections w on w.unit_id=m.unit_id and w.session_name=m.session_name
 left join app_star_inbox_contacts c on c.unit_id=m.unit_id and c.session_name=m.session_name and c.chat_id=m.conversation_id
 left join app_star_inbox_contacts raw on raw.unit_id=m.unit_id and raw.session_name=m.session_name and raw.chat_id=m.chat_id
 where m.unit_id=$1 order by m.conversation_id,m.message_at desc,m.id desc`,[unitId]);
 const messages=chat?await queryDb(`select m.id,m.body,m.message_at::text,m.has_media,m.direction,greatest(m.ack,a.ack) as ack
 from app_star_inbox_conversation_messages m join app_star_whatsapp_connections w on w.unit_id=m.unit_id and w.session_name=m.session_name
 left join app_star_inbox_acks a on a.session_name=m.session_name and a.provider_id=m.provider_id
 where m.unit_id=$1 and m.conversation_id=$2 order by m.message_at desc,m.id desc limit 200`,[unitId,chat]):{rows:[]};
 return {configured:!!configured.rows[0]?.configured_at,threads:threads.rows.sort((a,b)=>Date.parse(b.message_at)-Date.parse(a.message_at)).slice(0,200),messages:messages.rows.reverse()};
}

// Internal context, never an authorization to disclose a debt or contact the person.
// Re-evaluate against the current portfolio and session on each request.
export async function inboxFinancialContext(unitId:string,chat:string):Promise<FinancialContext>{
 await ensureInbox();
 const empty=(status:FinancialContext["status"]):FinancialContext=>({status,identityVerified:false,canDisclose:false,candidate:null});
 const q=await queryDb<{phone:string|null}>(`select c.phone
 from app_star_whatsapp_connections w
 left join app_star_inbox_contacts c on c.unit_id=w.unit_id and c.session_name=w.session_name and c.chat_id=$2
 where w.unit_id=$1 and w.state<>'stopped'
 and exists(select 1 from app_star_inbox_conversation_messages m where m.unit_id=w.unit_id and m.session_name=w.session_name and m.conversation_id=$2)`,[unitId,chat]);
 if(q.rowCount!==1)return empty("unidentified");
 const direct=phoneFromJid(chat),cached=q.rows[0].phone;
 if(direct&&cached&&exactFinancialPhone(direct)!==exactFinancialPhone(cached))return empty("ambiguous");
 const phone=direct??cached;
 if(!exactFinancialPhone(phone))return empty("unidentified");
 const workspace=await listFinancialWorkspace(unitId);
 const match=matchFinancialPhone(phone,workspace.rows);
 if(!match.candidate)return empty(match.status);
 const t=match.candidate;
 const detail=await financialWorkspaceDetail(unitId,t.id);
 if(!detail||exactFinancialPhone(detail.title.phone)!==exactFinancialPhone(phone))return empty("unidentified");
 const title=detail.title;
 return {status:"candidate",identityVerified:false,canDisclose:false,candidate:{
 id:t.id,studentName:title.student_name,course:title.course_name??null,className:title.class_name??null,
 financialStatus:title.status,sourceStatus:title.source_status??null,amount:title.open_amount??null,currency:title.currency_code,
 dueDate:title.due_date??null,language:t.language,stage:t.qualification.stage,reviewReasons:[...t.review_reasons,...(!title.due_date?["Vencimento não informado; confirmar exigibilidade."]:[])],
 timeline:detail.timeline.slice(-5).map(e=>({id:e.id,kind:e.kind,content:e.content,created_at:e.created_at})),
 }};
}

// Read-only recommendation over persisted, scoped conversation history.
// Include historical stop requests, not merely the newest visible messages.
export async function inboxNegotiationGuidance(unitId:string,chat:string){
 await ensureInbox();
 const q=await queryDb<{body:string;has_media:boolean}>(`select m.body,m.has_media from app_star_inbox_conversation_messages m
 join app_star_whatsapp_connections w on w.unit_id=m.unit_id and w.session_name=m.session_name
 where m.unit_id=$1 and m.conversation_id=$2 and m.direction='inbound' order by m.message_at,m.id limit 5001`,[unitId,chat]);
 if(!q.rowCount){
 const existing=await queryDb(`select 1 from app_star_inbox_conversation_messages m join app_star_whatsapp_connections w on w.unit_id=m.unit_id and w.session_name=m.session_name where m.unit_id=$1 and m.conversation_id=$2 limit 1`,[unitId,chat]);
 if(!existing.rowCount)return null;
 }
 if(q.rows.length>5000)return {intent:"other",route:"review",summary:"Histórico extenso; revisão humana necessária.",language:null,reasons:["Limite de análise automática atingido."],policyConfigured:false,policy:{maxInstallments:1,maxDiscountPct:0},canOffer:false,canSend:false};
 const [context,policy]=await Promise.all([inboxFinancialContext(unitId,chat),employeePolicy(unitId)]);
 return negotiationGuidance(context,q.rows,policy.policy,policy.configured);
}
