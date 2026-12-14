import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrChannelSchema} from "@/lib/server/sdr-channel";
import {ensureSdrOperations,unitLock,liveEligibility,campaign} from "@/lib/server/sdr-operations";
import {isSdrChannelName} from "@/lib/sdr-channel";
import {parseSdrInbound} from "@/lib/sdr-inbound";
let schema:Promise<void>|null=null;
export function ensureSdrInbound(){
 return schema??=(async()=>{
  await ensureSdrOperations();await ensureSdrChannelSchema();
  await ensureRuntimeSchema("sdr-inbound-v2",`
   create table if not exists app_sdr_inbound_messages(
    id uuid primary key default gen_random_uuid(),unit_id uuid not null,
    member_id uuid not null,session_name text not null,provider_id text not null,
    phone text not null,body text not null,received_at timestamptz not null,
    created_at timestamptz not null default now(),
    unique(session_name,phone,provider_id),
    foreign key(unit_id,member_id) references app_sdr_members(unit_id,id)
   );
   alter table app_sdr_inbound_messages add column if not exists media_type text;
   alter table app_sdr_inbound_messages add column if not exists media_mime text;
   alter table app_sdr_inbound_messages add column if not exists media_bytes bigint;
   alter table app_sdr_inbound_messages add column if not exists media_jid text;
   alter table app_sdr_inbound_messages add column if not exists media_status text check(media_status in ('pending','ready','failed','reviewed'));
   alter table app_sdr_inbound_messages add column if not exists media_reason text;
   create index if not exists app_sdr_media_pending on app_sdr_inbound_messages(unit_id,member_id,received_at) where media_status='pending';
   create index if not exists app_sdr_inbound_member on app_sdr_inbound_messages(unit_id,member_id,received_at desc,id);
   alter table app_sdr_jobs drop constraint if exists app_sdr_jobs_kind_check;
   alter table app_sdr_jobs add constraint app_sdr_jobs_kind_check check(kind in ('activation','followup','inbound'));
  `);
 })().catch(e=>{schema=null;throw e});
}
export async function receiveSdrInbound(payload:unknown,token:string){
 await ensureSdrInbound();
 const auth=await queryDb("select unit_id,session_name from app_sdr_whatsapp_connections where webhook_token=$1 and enabled and webhook_configured_at is not null",[token]);
 const channel=auth.rows[0];if(!channel||!isSdrChannelName(channel.session_name,channel.unit_id))return 401;
 const msg=parseSdrInbound(payload);
 if(!msg)return 204;
 if(msg.instance!==channel.session_name)return 403;
 const unit=channel.unit_id;
 return withTransaction(async c=>{
  await unitLock(c,unit);
  const active=await c.query("select 1 from app_sdr_whatsapp_connections where unit_id=$1 and session_name=$2 and webhook_token=$3 and enabled and webhook_configured_at is not null for share",[unit,msg.instance,token]);
  if(!active.rowCount)return 401;
  // Only attach messages to an approved, unambiguous campaign member. No CRM imports.
  const member=await c.query("select id,contact_id,campaign_id,state from app_sdr_members where unit_id=$1 and phone=$2 and state<>'closed' for update",[unit,msg.phone]);
  const m=member.rows[0];
  if(!m){
   // Honor explicit opt-out even when no active campaign exists, without retaining the message body.
   if(msg.optOut)await c.query("insert into app_sdr_suppressions(unit_id,phone,reason) values($1,$2,'whatsapp_opt_out') on conflict do nothing",[unit,msg.phone]);
   return 204;
  }
  const r=await c.query("insert into app_sdr_inbound_messages(unit_id,member_id,session_name,provider_id,phone,body,received_at,media_type,media_mime,media_bytes,media_jid,media_status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict(session_name,phone,provider_id) do nothing returning id",[unit,m.id,msg.instance,msg.id,msg.phone,msg.text,msg.timestamp,msg.mediaType,msg.mime,msg.bytes,msg.mediaType?msg.remoteJid:null,msg.mediaType&&!msg.optOut?"pending":null]);
  if(!r.rowCount)return 204;
  await c.query("insert into app_sdr_memory_events(unit_id,member_id,request_id,kind,body) values($1,$2,$3,'note',$4)",[unit,m.id,r.rows[0].id,"WhatsApp recebido: "+msg.text]);
  await c.query("update app_sdr_members set updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
  if(msg.optOut){
   await c.query("insert into app_sdr_suppressions(unit_id,phone,reason) values($1,$2,'whatsapp_opt_out') on conflict do nothing",[unit,msg.phone]);
   await c.query("update app_sdr_jobs set state='cancelled',reason='suppressed',completed_at=now() where unit_id=$1 and member_id=$2 and state in ('queued','review')",[unit,m.id]);
   await c.query("update app_sdr_members set state='closed',updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
   await c.query("update app_sdr_list_contacts set state='excluded',reason='suppressed' where unit_id=$1 and phone=$2 and (id=$3 or state in ('review','excluded'))",[unit,msg.phone,m.contact_id]);
   return 204;
  }
  if(m.state==="qualified")return 204;
  const p=await campaign(c,unit,m.campaign_id);
  if(!["planning","paused"].includes(p.status)||!p.class_available||p.list_status!=="draft"||await liveEligibility(c,unit,msg.phone))return 204;
  // An inbound message supersedes silence-based tasks. A duplicate cannot create another task.
  const newer=await c.query("select 1 from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 and received_at>$3 limit 1",[unit,m.id,msg.timestamp]);
  if(newer.rowCount)return 204;
  await c.query("update app_sdr_jobs set state='cancelled',reason='inbound_received',completed_at=now() where unit_id=$1 and member_id=$2 and state in ('queued','review') and kind<>'inbound'",[unit,m.id]);
  const settings=await c.query("select key,value from app_system_settings where key in ('system_locked',$1)",["system_locked_unit:"+unit]);
  const unlocked=settings.rows.find(x=>x.key==="system_locked")?.value==="false"&&!settings.rows.some(x=>x.key!=="system_locked"&&x.value!=="false");
  const review=unlocked&&p.status==="planning";
  await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,state,due_at,review_at) values($1,$2,'inbound',$3,now(),case when $3='review' then now() else null end) on conflict(member_id) where state in ('queued','review') do nothing",[unit,m.id,review?"review":"queued"]);
  await c.query("update app_sdr_members set state='conversation',updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
  await c.query("update app_sdr_list_contacts set state='conversation',reason='inbound_received' where unit_id=$1 and id=$2",[unit,m.contact_id]);
  return 204;
 });
}
