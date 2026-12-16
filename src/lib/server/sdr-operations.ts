import type {PoolClient} from "pg";
import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrIntelligence} from "@/lib/server/sdr-intelligence";
import {ensureSystemSettingsSchema} from "@/lib/server/system-settings";
import {SdrError} from "@/lib/server/sdr";
import {canonicalSdrPhone,classifySdrMatch} from "@/lib/sdr";
import {readSdrControl} from "@/lib/server/sdr-control";
import {mayScheduleFollowup,nextOperationalState,type SdrOperation} from "@/lib/sdr-operations";

let schema:Promise<void>|null=null;
export function ensureSdrOperations(){
 return schema??=(async()=>{
 await ensureSdrIntelligence();await ensureSystemSettingsSchema();
 await ensureRuntimeSchema("sdr-operations-v8",`
 create table if not exists app_sdr_campaigns(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),
 list_id uuid not null,agent_version_id uuid not null,status text not null default 'draft' check(status in ('draft','planning','paused','closed')),
 created_by uuid references app_users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(unit_id,id),
 foreign key(unit_id,list_id) references app_sdr_lists(unit_id,id),
 foreign key(unit_id,agent_version_id) references app_sdr_agent_versions(unit_id,id));
 alter table app_sdr_campaigns drop constraint if exists app_sdr_campaigns_unit_id_list_id_key;
 create unique index if not exists app_sdr_campaign_one_active_list on app_sdr_campaigns(unit_id,list_id) where status<>'closed';
 create table if not exists app_sdr_members(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null,campaign_id uuid not null,
 contact_id uuid not null references app_sdr_list_contacts(id),phone text not null,
 state text not null default 'ready' check(state in ('ready','contacted','conversation','followup','qualified','closed')),
 permission_ref text not null,approved_by uuid references app_users(id),approved_at timestamptz not null default now(),
 summary text not null default '',updated_at timestamptz not null default now(),
 unique(unit_id,id),unique(campaign_id,contact_id),
 foreign key(unit_id,campaign_id) references app_sdr_campaigns(unit_id,id));
 alter table app_sdr_campaigns add column if not exists autonomous boolean not null default false;
 alter table app_sdr_members add column if not exists human_paused boolean not null default false;
 create unique index if not exists app_sdr_member_active_phone on app_sdr_members(unit_id,phone) where state<>'closed';
 create table if not exists app_sdr_suppressions(
 unit_id uuid not null references app_units(id),phone text not null,reason text not null,
 created_by uuid references app_users(id),created_at timestamptz not null default now(),primary key(unit_id,phone));
 create table if not exists app_sdr_memory_events(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null,member_id uuid not null,request_id uuid not null,
 kind text not null check(kind in ('note','interaction')),body text not null,outcome text,followup_hours integer,
 actor_id uuid references app_users(id),created_at timestamptz not null default now(),
 unique(member_id,request_id),foreign key(unit_id,member_id) references app_sdr_members(unit_id,id));
 create table if not exists app_sdr_jobs(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null,member_id uuid not null,
 kind text not null check(kind in ('activation','followup')),state text not null default 'queued' check(state in ('queued','review','done','cancelled')),
 due_at timestamptz not null,review_at timestamptz,completed_at timestamptz,reason text,
 created_at timestamptz not null default now(),foreign key(unit_id,member_id) references app_sdr_members(unit_id,id));
 create unique index if not exists app_sdr_one_open_job on app_sdr_jobs(member_id) where state in ('queued','review');
 create index if not exists app_sdr_jobs_due on app_sdr_jobs(unit_id,due_at,id) where state='queued';

   create table if not exists app_sdr_dispatches(
    job_id uuid primary key references app_sdr_jobs(id),unit_id uuid not null,member_id uuid not null,
    request_id uuid not null,token uuid not null,
    state text not null check(state in ('reserved','sent','uncertain','skipped','handoff','closed','resolved')),
    body text not null default '',provider_id text,reason text,
    created_at timestamptz not null default now(),completed_at timestamptz,
    foreign key(unit_id,member_id) references app_sdr_members(unit_id,id)
   );
   alter table app_sdr_dispatches add column if not exists handoff_ack_state text check(handoff_ack_state in ('pending','reserved','sent','uncertain','not_sent'));
   alter table app_sdr_dispatches add column if not exists handoff_ack_body text;
   alter table app_sdr_dispatches add column if not exists handoff_ack_provider_id text;
   alter table app_sdr_dispatches add column if not exists handoff_ack_attempt_at timestamptz;
   alter table app_sdr_dispatches add column if not exists handoff_ack_completed_at timestamptz;
   alter table app_sdr_dispatches add column if not exists handoff_ack_reason text;
   create index if not exists app_sdr_ack_hourly on app_sdr_dispatches(unit_id,handoff_ack_attempt_at) where handoff_ack_attempt_at is not null;
   create index if not exists app_sdr_dispatch_member on app_sdr_dispatches(unit_id,member_id,created_at desc);

 create table if not exists app_sdr_manual_messages(
  id uuid primary key default gen_random_uuid(),unit_id uuid not null,member_id uuid not null,
  request_id uuid not null,actor_id uuid references app_users(id),body text not null,
  session_name text not null,state text not null check(state in ('reserved','sent','uncertain','failed','verified_sent','verified_not_sent')),
  provider_id text,reason text,created_at timestamptz not null default now(),completed_at timestamptz,
  resolved_by uuid references app_users(id),resolved_at timestamptz,
  unique(unit_id,request_id),foreign key(unit_id,member_id) references app_sdr_members(unit_id,id));
 create index if not exists app_sdr_manual_member on app_sdr_manual_messages(unit_id,member_id,created_at desc);
 create unique index if not exists app_sdr_manual_one_pending on app_sdr_manual_messages(member_id) where state in ('reserved','uncertain');
 create table if not exists app_sdr_preparation_batches(
  id uuid primary key default gen_random_uuid(),unit_id uuid not null,campaign_id uuid not null,
  request_id uuid not null,actor_id uuid references app_users(id),permission_ref text not null,
  result jsonb not null,created_at timestamptz not null default now(),
  unique(unit_id,request_id),foreign key(unit_id,campaign_id) references app_sdr_campaigns(unit_id,id));
 create table if not exists app_sdr_worker_retries(
  job_id uuid primary key references app_sdr_jobs(id),unit_id uuid not null references app_units(id),
  attempts integer not null default 0,next_attempt_at timestamptz,needs_review boolean not null default false,
  updated_at timestamptz not null default now());
 create table if not exists app_sdr_recovery_events(
  unit_id uuid not null references app_units(id),request_id uuid not null,job_id uuid not null references app_sdr_jobs(id),
  member_id uuid not null,actor_id uuid not null references app_users(id),action text not null,
  prior jsonb not null,created_at timestamptz not null default now(),primary key(unit_id,request_id),
  foreign key(unit_id,member_id) references app_sdr_members(unit_id,id));
 create index if not exists app_sdr_recovery_job on app_sdr_recovery_events(unit_id,job_id,created_at desc);
 create index if not exists app_sdr_worker_retries_unit on app_sdr_worker_retries(unit_id,needs_review);
 create table if not exists app_sdr_control(
  unit_id uuid primary key references app_units(id),settings jsonb not null,revision integer not null default 1,
  updated_at timestamptz not null default now(),updated_by uuid references app_users(id));
 create table if not exists app_sdr_control_history(
  unit_id uuid not null references app_units(id),revision integer not null,settings jsonb not null,
  actor_id uuid not null references app_users(id),created_at timestamptz not null default now(),primary key(unit_id,revision));
 create index if not exists app_sdr_memory_member on app_sdr_memory_events(unit_id,member_id,created_at desc);
 `);
 })().catch(e=>{schema=null;throw e});
}
export async function unitLock(c:PoolClient,unit:string){
 await c.query("select pg_advisory_xact_lock(hashtext($1))",["sdr-operations:"+unit]);
}
export async function requireUnlocked(c:PoolClient,unit:string){
 const r=await c.query("select key,value from app_system_settings where key in ('system_locked', $1) for share",["system_locked_unit:"+unit]);
 if(r.rows.find(x=>x.key==="system_locked")?.value!=="false"||r.rows.some(x=>x.key!=="system_locked"&&x.value!=="false"))throw new SdrError("Sistema temporariamente restrito. A fila permanece suspensa.",423);
}
export async function campaign(c:PoolClient,unit:string,id:string){
 const r=await c.query(`select p.*,l.attendance_id,l.course_id,l.status list_status,v.max_followups,v.version,
 (a.status='active' and co.status='active' and a.course_id=l.course_id and a.class_date >= (now() at time zone 'America/Sao_Paulo')::date) class_available
 from app_sdr_campaigns p join app_sdr_lists l on l.id=p.list_id and l.unit_id=p.unit_id
 join app_sdr_agent_versions v on v.id=p.agent_version_id and v.unit_id=p.unit_id
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id
 join app_courses co on co.id=l.course_id and co.unit_id=l.unit_id
 where p.unit_id=$1 and p.id=$2 for update of p`,[unit,id]);
 if(!r.rowCount)throw new SdrError("Campanha não encontrada.",404);
 return r.rows[0];
}
async function contact(c:PoolClient,unit:string,list:string,id:string){
 const r=await c.query("select * from app_sdr_list_contacts where unit_id=$1 and list_id=$2 and id=$3 for update",[unit,list,id]);
 if(!r.rowCount)throw new SdrError("Contato não encontrado nesta lista.",404);
 return r.rows[0];
}
async function member(c:PoolClient,unit:string,campaignId:string,contactId:string){
 const r=await c.query("select * from app_sdr_members where unit_id=$1 and campaign_id=$2 and contact_id=$3 for update",[unit,campaignId,contactId]);
 if(!r.rowCount)throw new SdrError("Contato ainda não revisado.",409);
 return r.rows[0];
}
export async function liveEligibility(c:PoolClient,unit:string,phone:string){
 if(canonicalSdrPhone(phone)!==phone)return "invalid";
 if((await c.query("select 1 from app_sdr_suppressions where unit_id=$1 and phone=$2",[unit,phone])).rowCount)return "suppressed";
 const r=await c.query<{id:string;stage:string;assigned:boolean}>(`select id,stage,(created_by is not null and not shared_queue) assigned from app_leads
 where unit_id=$1 and (regexp_replace(phone,'[^0-9]','','g') in ($2,$3) or regexp_replace(coalesce(phone2,''),'[^0-9]','','g') in ($2,$3)) for share`,[unit,phone,phone.slice(2)]);
 const classified=classifySdrMatch(r.rows);
 return classified.state==="excluded"?classified.reason:null;
}
async function setState(c:PoolClient,unit:string,m:{id:string;contact_id:string},state:string,reason:string){
 await c.query("update app_sdr_members set state=$3,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id,state]);
 await c.query("update app_sdr_list_contacts set state=$3,reason=$4 where unit_id=$1 and id=$2",[unit,m.contact_id,state,reason]);
}
async function cancelJobs(c:PoolClient,unit:string,memberId:string,reason:string){
 await c.query("update app_sdr_jobs set state='cancelled',reason=$3,completed_at=now() where unit_id=$1 and member_id=$2 and state in ('queued','review')",[unit,memberId,reason]);
}
export async function getSdrOperations(unit:string,campaignId:string|null,page:number){
 await ensureSdrOperations();
 if(!campaignId){
 const [campaigns,lists,lock]=await Promise.all([
 queryDb(`select p.id,p.status,p.autonomous,p.list_id,l.name,l.goal,v.version,a.class_date::text,c.name course_name,
 count(m.id)::int approved,count(m.id) filter(where m.state='closed')::int closed,
 (select count(*)::int from app_sdr_jobs j join app_sdr_members x on x.id=j.member_id and x.unit_id=j.unit_id where x.campaign_id=p.id and j.unit_id=p.unit_id and j.state='queued') queued,
 (select count(*)::int from app_sdr_jobs j join app_sdr_members x on x.id=j.member_id and x.unit_id=j.unit_id where x.campaign_id=p.id and j.unit_id=p.unit_id and j.state='review') review
 from app_sdr_campaigns p join app_sdr_lists l on l.id=p.list_id and l.unit_id=p.unit_id
 join app_sdr_agent_versions v on v.id=p.agent_version_id and v.unit_id=p.unit_id
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id join app_courses c on c.id=l.course_id and c.unit_id=l.unit_id
 left join app_sdr_members m on m.campaign_id=p.id and m.unit_id=p.unit_id where p.unit_id=$1
 group by p.id,l.name,l.goal,v.version,a.class_date,c.name order by p.created_at desc limit 100`,[unit]),
 queryDb(`select l.id,l.name,c.name course_name,a.class_date::text from app_sdr_lists l
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id join app_courses c on c.id=l.course_id and c.unit_id=l.unit_id
 where l.unit_id=$1 and l.status='draft' and a.status='active' and c.status='active' and a.course_id=l.course_id
 and a.class_date >= (now() at time zone 'America/Sao_Paulo')::date
 and not exists(select 1 from app_sdr_campaigns p where p.unit_id=l.unit_id and p.list_id=l.id and p.status<>'closed')
 order by l.created_at desc limit 100`,[unit]),
 queryDb("select key,value from app_system_settings where key in ('system_locked',$1)",["system_locked_unit:"+unit])]);
 return {campaigns:campaigns.rows,lists:lists.rows,systemLocked:lock.rows.find(x=>x.key==="system_locked")?.value!=="false"||lock.rows.some(x=>x.key!=="system_locked"&&x.value!=="false"),dispatchEnabled:false};
 }
 const p=await queryDb("select id,list_id,status,autonomous from app_sdr_campaigns where unit_id=$1 and id=$2",[unit,campaignId]);
 if(!p.rowCount)throw new SdrError("Campanha não encontrada.",404);
 const [rows,total,jobs,batchSummary]=await Promise.all([
 queryDb(`select x.id,x.full_name,x.phone,x.state,x.reason,m.id member_id,m.state member_state,m.summary,m.human_paused,
 (select d.state from app_sdr_dispatches d where d.unit_id=m.unit_id and d.member_id=m.id and d.state in ('uncertain','reserved') order by d.created_at desc limit 1) dispatch_attention,
 s.phone is not null suppressed,exists(select 1 from app_sdr_jobs j where j.unit_id=x.unit_id and j.member_id=m.id and j.state='review') job_in_review,coalesce(e.items,'[]'::jsonb) events
 from app_sdr_list_contacts x left join app_sdr_members m on m.contact_id=x.id and m.campaign_id=$2 and m.unit_id=x.unit_id
 left join app_sdr_suppressions s on s.unit_id=x.unit_id and s.phone=x.phone
 left join lateral (select jsonb_agg(to_jsonb(ev) order by ev.created_at desc) items from
 (select kind,body,outcome,created_at from app_sdr_memory_events where unit_id=x.unit_id and member_id=m.id order by created_at desc,id limit 5) ev) e on true
 where x.unit_id=$1 and x.list_id=$3 order by x.source_row,x.id limit 30 offset $4`,[unit,campaignId,p.rows[0].list_id,(page-1)*30]),
 queryDb("select count(*)::int count from app_sdr_list_contacts where unit_id=$1 and list_id=$2",[unit,p.rows[0].list_id]),
 queryDb(`select j.id,j.kind,j.state,j.due_at,j.reason,d.state dispatch_state,x.full_name,x.id contact_id,coalesce(w.attempts,0) worker_attempts,coalesce(w.needs_review,false) worker_needs_review,w.next_attempt_at from app_sdr_jobs j
 join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id join app_sdr_list_contacts x on x.id=m.contact_id and x.unit_id=m.unit_id
 left join app_sdr_dispatches d on d.job_id=j.id and d.unit_id=j.unit_id
 left join app_sdr_worker_retries w on w.job_id=j.id and w.unit_id=j.unit_id
 where j.unit_id=$1 and m.campaign_id=$2 order by case when j.state='review' and w.needs_review then -1 when j.state in ('queued','review') then 0 else 1 end,j.due_at,j.id limit 100`,[unit,campaignId]),
 queryDb(`select l.source,count(x.id) filter(where x.state='review' and m.id is null)::int pending,
 count(x.id) filter(where x.state='excluded')::int excluded,count(m.id)::int prepared
 from app_sdr_lists l left join app_sdr_list_contacts x on x.unit_id=l.unit_id and x.list_id=l.id
 left join app_sdr_members m on m.unit_id=x.unit_id and m.contact_id=x.id and m.campaign_id=$2
 where l.unit_id=$1 and l.id=$3 group by l.id,l.source`,[unit,campaignId,p.rows[0].list_id])]);
 return {campaign:p.rows[0],contacts:rows.rows,total:total.rows[0].count,page,jobs:jobs.rows,batch:batchSummary.rows[0],dispatchEnabled:false};
}
// Called under the same unit lock as inbound, manual sends and autonomous dispatch.
async function restoreContactQueue(c:PoolClient,unit:string,m:any,p:any){
 const open=await c.query("select id,kind,due_at from app_sdr_jobs where unit_id=$1 and member_id=$2 and state in ('queued','review') for update",[unit,m.id]);
 if(open.rowCount)return {resume:"existing",kind:open.rows[0].kind,dueAt:open.rows[0].due_at};
 const timeline=await c.query(`select
 (select max(received_at) from app_sdr_inbound_messages where unit_id=$1 and member_id=$2) inbound_at,
 (select max(case when state='verified_sent' then created_at else completed_at end) from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('sent','verified_sent')) human_at,
 (select max(completed_at) from app_sdr_dispatches where unit_id=$1 and member_id=$2 and state in ('sent','handoff','closed','resolved')) auto_at,
 (select max(completed_at) from app_sdr_jobs where unit_id=$1 and member_id=$2 and state='done') done_at,
 (select count(*)::int from app_sdr_jobs where unit_id=$1 and member_id=$2 and kind='followup') used`,[unit,m.id]);
 const t=timeline.rows[0],ms=(v:unknown)=>v?new Date(v as string).getTime():0;
 const human=ms(t.human_at),auto=ms(t.auto_at),done=ms(t.done_at),inbound=ms(t.inbound_at);
 if(inbound>Math.max(human,auto,done)){
  const r=await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at,reason) values($1,$2,'inbound',now(),'human_resume_inbound') returning due_at",[unit,m.id]);
  await setState(c,unit,m,"conversation","human_resume_inbound");
  return {resume:"scheduled",kind:"inbound",dueAt:r.rows[0].due_at};
 }
 // A human already spoke to this contact: do not create a new initial activation.
 // Only repair a return after an actual confirmed manual send, not an explicit
 // operator record that chose no further follow-up, or a completed later AI task.
 if(human>0&&human>=Math.max(auto,done)){
  if(p.max_followups<=0)return {resume:"limit"};
  const {settings}=await readSdrControl(unit,c);
  const due=await c.query(`select greatest(now(),$1::timestamptz+make_interval(hours=>$2::int)) due_at,
   (greatest(now(),$1::timestamptz+make_interval(hours=>$2::int)) at time zone 'America/Sao_Paulo')::date<=class_date valid
   from app_course_attendances where unit_id=$3 and id=$4`,[t.human_at,settings.firstFollowupHours,unit,p.attendance_id]);
  if(!due.rows[0]?.valid)return {resume:"class_date"};
  // Reuse a cancelled unsent follow-up slot instead of consuming the allowance twice.
  const reusable=await c.query(`select j.id from app_sdr_jobs j where j.unit_id=$1 and j.member_id=$2 and j.kind='followup'
   and j.state='cancelled' and j.reason='human_message'
   and not exists(select 1 from app_sdr_dispatches d where d.job_id=j.id)
   order by j.created_at desc,j.id limit 1 for update`,[unit,m.id]);
  if(reusable.rowCount&&t.used<=p.max_followups){
   await c.query("update app_sdr_jobs set state='queued',due_at=$3,review_at=null,completed_at=null,reason='human_resume_followup' where unit_id=$1 and id=$2",[unit,reusable.rows[0].id,due.rows[0].due_at]);
   // The operator's confirmed manual intervention supplies a new context, but
   // only for an unsent cancelled job. Never clear an uncertain dispatch.
   await c.query("delete from app_sdr_worker_retries where unit_id=$1 and job_id=$2",[unit,reusable.rows[0].id]);
  }else{
   if(t.used>=p.max_followups)return {resume:"limit"};
   await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at,reason) values($1,$2,'followup',$3,'human_resume_followup')",[unit,m.id,due.rows[0].due_at]);
  }
  await setState(c,unit,m,"followup","human_resume_followup");
  return {resume:"scheduled",kind:"followup",dueAt:due.rows[0].due_at};
 }
 if(m.state==="ready"&&!human&&!auto&&!done&&!inbound){
  const r=await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at,reason) values($1,$2,'activation',now(),'human_resume_activation') returning due_at",[unit,m.id]);
  return {resume:"scheduled",kind:"activation",dueAt:r.rows[0].due_at};
 }
 return {resume:"idle"};
}
export async function mutateSdrOperations(unit:string,actor:string,op:SdrOperation){
 await ensureSdrOperations();
 if(op.action==="resumeContact")await (await import("@/lib/server/sdr-inbound")).ensureSdrInbound();
 if(op.action==="retryJob"||op.action==="resolveDispatch")await (await import("@/lib/server/sdr-autonomous")).ensureSdrScheduler();
 return withTransaction(async c=>{
 await unitLock(c,unit);
 if(op.action==="create"){
 await requireUnlocked(c,unit);
 const existing=await c.query("select id from app_sdr_campaigns where unit_id=$1 and list_id=$2 and status<>'closed'",[unit,op.listId]);if(existing.rowCount)return {id:existing.rows[0].id,replayed:true};
 const r=await c.query(`insert into app_sdr_campaigns(unit_id,list_id,agent_version_id,created_by)
 select l.unit_id,l.id,v.id,$3 from app_sdr_lists l
 join app_sdr_agent_versions v on v.unit_id=l.unit_id and v.status='published'
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id join app_courses co on co.id=l.course_id and co.unit_id=l.unit_id
 where l.unit_id=$1 and l.id=$2 and l.status='draft' and a.status='active' and co.status='active' and a.course_id=l.course_id
 and a.class_date >= (now() at time zone 'America/Sao_Paulo')::date returning id`,[unit,op.listId,actor]);
 if(!r.rowCount)throw new SdrError("Lista válida e agente publicado são obrigatórios.",400);
 return {id:r.rows[0].id,replayed:false};
 }
 const p=await campaign(c,unit,op.campaignId);
 if(op.action==="approveBatch"){
  await requireUnlocked(c,unit);
  const previous=await c.query("select campaign_id,actor_id,permission_ref,result from app_sdr_preparation_batches where unit_id=$1 and request_id=$2",[unit,op.requestId]);
  if(previous.rowCount){
   const r=previous.rows[0];
   if(r.campaign_id!==p.id||r.actor_id!==actor||r.permission_ref!==op.permissionRef||(r.result.requestedLimit??null)!==(op.limit??null))throw new SdrError("Solicitação de lote já utilizada.",409);
   return {...r.result,replayed:true};
  }
  if(p.status==="closed"||p.autonomous)throw new SdrError("Pause a campanha antes de preparar novos contatos.",409);
  if(!p.class_available||p.list_status!=="draft")throw new SdrError("Turma ou lista indisponível.",409);
  const rows=await c.query<{id:string;phone:string}>(`select x.id,x.phone from app_sdr_list_contacts x
   where x.unit_id=$1 and x.list_id=$2 and x.state='review'
   and not exists(select 1 from app_sdr_members m where m.unit_id=x.unit_id and m.campaign_id=$3 and m.contact_id=x.id)
   order by x.source_row,x.id for update of x`,[unit,p.list_id,p.id]);
  if(rows.rows.length>2000)throw new SdrError("Lista excede o limite de 2.000 contatos.",409);
  const reasons:Record<string,number>={};
  const denied:Array<{id:string;reason:string}>=[];
  const approved:Array<{id:string;phone:string}>=[];
  const phones=rows.rows.map(x=>x.phone).filter(phone=>canonicalSdrPhone(phone)===phone);
  const variants=[...new Set(phones.flatMap(phone=>[phone,phone.slice(2)]))];
  // Re-evaluate the complete batch against the current CRM, not import-time snapshots.
  const crm=await c.query<{id:string;phone:string;phone2:string|null;stage:string;assigned:boolean}>(`select id,phone,phone2,stage,(created_by is not null and not shared_queue) assigned from app_leads
   where unit_id=$1 and (regexp_replace(phone,'[^0-9]','','g')=any($2::text[]) or regexp_replace(coalesce(phone2,''),'[^0-9]','','g')=any($2::text[])) for share`,[unit,variants]);
  const matches=new Map<string,Map<string,{id:string;stage:string;assigned:boolean}>>();
  const variantMap=new Map<string,string>();
  for(const phone of phones){variantMap.set(phone,phone);variantMap.set(phone.slice(2),phone)}
  for(const lead of crm.rows)for(const raw of [lead.phone,lead.phone2]){
   const phone=variantMap.get((raw??"").replace(/\D/g,""));if(!phone)continue;
   const entries=matches.get(phone)??new Map();entries.set(lead.id,lead);matches.set(phone,entries);
  }
  const suppressed=new Set((await c.query("select phone from app_sdr_suppressions where unit_id=$1 and phone=any($2::text[])",[unit,phones])).rows.map(r=>r.phone));
  const active=new Set((await c.query("select phone from app_sdr_members where unit_id=$1 and phone=any($2::text[]) and state<>'closed'",[unit,phones])).rows.map(r=>r.phone));
  const priorPhones=new Set((await c.query("select m.phone from app_sdr_members m join app_sdr_campaigns p on p.unit_id=m.unit_id and p.id=m.campaign_id where m.unit_id=$1 and p.list_id=$2 and p.id<>$3 and m.phone=any($4::text[])",[unit,p.list_id,p.id,phones])).rows.map(r=>r.phone));
  for(const x of rows.rows){
   const classified=classifySdrMatch(Array.from(matches.get(x.phone)?.values()??[]));
   const reason=canonicalSdrPhone(x.phone)!==x.phone?"invalid":suppressed.has(x.phone)?"suppressed":classified.state==="excluded"?classified.reason:active.has(x.phone)?"active_campaign":priorPhones.has(x.phone)?"prior_campaign":null;
   if(reason){denied.push({id:x.id,reason});reasons[reason]=(reasons[reason]??0)+1}
   else if(approved.length<(op.limit??2000))approved.push(x);
  }
  // Persist one audit reference per contact. The operator attests the reference covers the entire list.
  const inserted=await c.query<{id:string;contact_id:string}>(`insert into app_sdr_members(unit_id,campaign_id,contact_id,phone,permission_ref,approved_by)
   select $1,$2,x.id,x.phone,$3,$4 from unnest($5::uuid[],$6::text[]) as x(id,phone)
   on conflict do nothing returning id,contact_id`,[unit,p.id,op.permissionRef,actor,approved.map(x=>x.id),approved.map(x=>x.phone)]);
  const insertedIds=new Set(inserted.rows.map(x=>x.contact_id));
  for(const x of approved)if(!insertedIds.has(x.id)){denied.push({id:x.id,reason:"active_campaign"});reasons.active_campaign=(reasons.active_campaign??0)+1}
  await c.query("update app_sdr_list_contacts set state='ready',reason='batch_permission' where unit_id=$1 and list_id=$2 and id=any($3::uuid[])",[unit,p.list_id,inserted.rows.map(x=>x.contact_id)]);
  await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at) select $1,id,'activation',now() from unnest($2::uuid[]) as t(id)",[unit,inserted.rows.map(x=>x.id)]);
  // Dynamic exclusions remain available for a future explicit review, never enrolled automatically.
  await c.query(`update app_sdr_list_contacts x set reason=t.reason,state=case when t.reason='suppressed' then 'excluded' else x.state end
   from unnest($3::uuid[],$4::text[]) t(id,reason) where x.unit_id=$1 and x.list_id=$2 and x.id=t.id`,[unit,p.list_id,denied.map(x=>x.id),denied.map(x=>x.reason)]);
  const result={prepared:inserted.rowCount??0,skipped:denied.length,reasons,examined:rows.rows.length,requestedLimit:op.limit??null,dispatchEnabled:false};
  await c.query("insert into app_sdr_preparation_batches(unit_id,campaign_id,request_id,actor_id,permission_ref,result) values($1,$2,$3,$4,$5,$6::jsonb)",[unit,p.id,op.requestId,actor,op.permissionRef,JSON.stringify(result)]);
  return {...result,replayed:false};
 }
 if(op.action==="plan"||op.action==="pause"||op.action==="close"){
 if(p.status==="closed")throw new SdrError("Campanha encerrada.",409);
 if(op.action==="plan"){
  await requireUnlocked(c,unit);if(!p.class_available||p.list_status!=="draft")throw new SdrError("Turma ou lista indisponível.",409);
  const prepared=await c.query("select 1 from app_sdr_members where unit_id=$1 and campaign_id=$2 and state not in ('closed','qualified') limit 1",[unit,p.id]);
  if(!prepared.rowCount)throw new SdrError("Nenhum contato preparado para a IA. Prepare a carteira antes de iniciar a campanha.",409);
 }
 const state=op.action==="plan"?"planning":op.action==="pause"?"paused":"closed";
 await c.query("update app_sdr_campaigns set status=$3,autonomous=($3='planning'),updated_at=now() where unit_id=$1 and id=$2",[unit,p.id,state]);
 if(state==="closed"){
 await c.query("update app_sdr_jobs j set state='cancelled',reason='campaign_closed',completed_at=now() from app_sdr_members m where m.unit_id=$1 and m.campaign_id=$2 and j.unit_id=m.unit_id and j.member_id=m.id and j.state in ('queued','review')",[unit,p.id]);
 await c.query("update app_sdr_list_contacts x set state='closed',reason='campaign_closed' from app_sdr_members m where m.unit_id=$1 and m.campaign_id=$2 and m.state<>'closed' and x.unit_id=m.unit_id and x.id=m.contact_id",[unit,p.id]);
 await c.query("update app_sdr_members set state='closed',updated_at=now() where unit_id=$1 and campaign_id=$2 and state<>'closed'",[unit,p.id]);
 }
 return {status:state};
 }
 if(op.action==="tick"){
 await requireUnlocked(c,unit);
 if(p.status!=="planning")throw new SdrError("Campanha não está em planejamento ativo.",409);
 // Internal review jobs only. Claim, check and finish in one transaction; no external side effects.
 const r=await c.query(`select j.id job_id,m.id,m.contact_id,m.phone,m.state from app_sdr_jobs j
 join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 where j.unit_id=$1 and m.campaign_id=$2 and j.state='queued' and j.due_at<=now()
 order by j.due_at,j.id limit 25 for update of j,m skip locked`,[unit,p.id]);
 let prepared=0,cancelled=0;
 for(const m of r.rows){
 const reason=!p.class_available||p.list_status!=="draft"?"class_unavailable":m.state==="closed"||m.state==="qualified"?"inactive_member":await liveEligibility(c,unit,m.phone);
 if(reason){await cancelJobs(c,unit,m.id,reason);await setState(c,unit,m,"closed",reason);cancelled++}
 else{await c.query("update app_sdr_jobs set state='review',review_at=now() where id=$1 and unit_id=$2 and state='queued'",[m.job_id,unit]);prepared++}
 }
 return {prepared,cancelled,dispatchEnabled:false};
 }
 const x=await contact(c,unit,p.list_id,op.contactId);
 if(op.action==="retryJob"||op.action==="resolveDispatch"){
  await requireUnlocked(c,unit);
  const m=await member(c,unit,p.id,x.id);
  const action=op.action==="retryJob"?"retry":op.resolution;
  const previous=await c.query("select job_id,member_id,actor_id,action from app_sdr_recovery_events where unit_id=$1 and request_id=$2",[unit,op.requestId]);
  if(previous.rowCount){
   const e=previous.rows[0];if(e.job_id!==op.jobId||e.member_id!==m.id||e.actor_id!==actor||e.action!==action)throw new SdrError("Solicitação já utilizada.",409);
   return {saved:true,replayed:true,recovery:action};
  }
  const jobs=await c.query("select * from app_sdr_jobs where unit_id=$1 and member_id=$2 and id=$3 for update",[unit,m.id,op.jobId]);
  const j=jobs.rows[0];if(!j)throw new SdrError("Tarefa não encontrada neste contato.",404);
  const dispatch=await c.query("select * from app_sdr_dispatches where unit_id=$1 and member_id=$2 and job_id=$3 for update",[unit,m.id,j.id]);
  const d=dispatch.rows[0];
  if(op.action==="retryJob"){
   if(j.state!=="review"||p.status!=="planning"||!p.autonomous||!p.class_available||p.list_status!=="draft"||m.human_paused||["closed","qualified"].includes(m.state)||x.state==="transferred")throw new SdrError("Tarefa não está disponível para recuperação automática.",409);
   if(await liveEligibility(c,unit,m.phone))throw new SdrError("Contato não elegível.",409);
   if(d||(await c.query("select 1 from app_sdr_dispatches where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount||(await c.query("select 1 from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount)throw new SdrError("Envio já registrado ou pendente de conferência; recuperação bloqueada.",409);
   if((await c.query("select 1 from app_sdr_worker_state where unit_id=$1 and lease_until>now()",[unit])).rowCount)throw new SdrError("Fila em processamento. Atualize e tente novamente.",409);
   if((await c.query("select 1 from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 and media_status in ('pending','failed')",[unit,m.id])).rowCount)throw new SdrError("Arquivo pendente de revisão humana.",409);
   const retry=await c.query("select * from app_sdr_worker_retries where unit_id=$1 and job_id=$2 for update",[unit,j.id]);
   if(!retry.rows[0]?.needs_review)throw new SdrError("A tarefa não está suspensa por falhas.",409);
   const count=await c.query("select count(*)::int n from app_sdr_recovery_events where unit_id=$1 and job_id=$2 and action='retry' and created_at>now()-interval '1 hour'",[unit,j.id]);
   if(count.rows[0].n>=2)throw new SdrError("Limite de duas recuperações por hora. Revise a causa da falha.",429);
   if((await c.query("select 1 from app_sdr_response_drafts where unit_id=$1 and job_id=$2 and status='pending' and created_at>=now()-interval '2 minutes'",[unit,j.id])).rowCount)throw new SdrError("Já existe proposta em processamento.",409);
   await c.query("insert into app_sdr_recovery_events(unit_id,request_id,job_id,member_id,actor_id,action,prior) values($1,$2,$3,$4,$5,$6,$7::jsonb)",[unit,op.requestId,j.id,m.id,actor,action,JSON.stringify({attempts:retry.rows[0].attempts,nextAttempt:retry.rows[0].next_attempt_at})]);
   await c.query("update app_sdr_response_drafts set status='failed',completed_at=now() where unit_id=$1 and job_id=$2 and status='pending'",[unit,j.id]);
   await c.query("update app_sdr_worker_retries set attempts=0,next_attempt_at=now(),needs_review=false,updated_at=now() where unit_id=$1 and job_id=$2",[unit,j.id]);
   await c.query("update app_sdr_members set updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
   await c.query("update app_sdr_jobs set reason='operator_retry' where unit_id=$1 and id=$2",[unit,j.id]);
   return {saved:true,replayed:false,recovery:action};
  }
  if(!d||d.state!=="uncertain")throw new SdrError("Somente envio incerto pode ser conferido.",409);
  await c.query("insert into app_sdr_recovery_events(unit_id,request_id,job_id,member_id,actor_id,action,prior) values($1,$2,$3,$4,$5,$6,$7::jsonb)",[unit,op.requestId,j.id,m.id,actor,action,JSON.stringify({state:d.state,reason:d.reason,attemptedAt:d.created_at})]);
  await c.query("update app_sdr_dispatches set state='resolved',reason=$3,completed_at=now() where unit_id=$1 and job_id=$2",[unit,j.id,op.resolution]);
  // A resolved uncertain attempt is never automatically replayed. A human can send a new message
  // after checking the thread. Keep any newer task, and don't reopen terminal contacts.
  await c.query("update app_sdr_jobs set state=$3,reason=$4,completed_at=now() where unit_id=$1 and id=$2 and state in ('queued','review')",[unit,j.id,op.resolution==="verified_sent"?"done":"cancelled",op.resolution]);
  await c.query("insert into app_sdr_memory_events(unit_id,member_id,request_id,kind,body,actor_id) values($1,$2,$3,'note',$4,$5)",[unit,m.id,op.requestId,op.resolution==="verified_sent"?"Envio da IA conferido pelo operador no WhatsApp: "+d.body:"Operador conferiu que o envio incerto da IA não ocorreu. Atendimento humano necessário.",actor]);
  if(!["closed","qualified"].includes(m.state)&&x.state!=="transferred"){
   if(op.resolution==="verified_sent"&&m.state==="ready")await setState(c,unit,m,"contacted","verified_sent");
   await c.query("update app_sdr_members set human_paused=true,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
  }
  return {saved:true,replayed:false,recovery:action};
 }
 if(op.action==="suppress"){
 await c.query("insert into app_sdr_suppressions(unit_id,phone,reason,created_by) values($1,$2,$3,$4) on conflict(unit_id,phone) do nothing",[unit,x.phone,op.reason,actor]);
 const ms=await c.query("select id,contact_id from app_sdr_members where unit_id=$1 and phone=$2 and state<>'closed' for update",[unit,x.phone]);
 for(const m of ms.rows){await cancelJobs(c,unit,m.id,"suppressed");await setState(c,unit,m,"closed","suppressed")}
 await c.query("update app_sdr_list_contacts set state='excluded',reason='suppressed' where unit_id=$1 and phone=$2 and state in ('review','excluded')",[unit,x.phone]);
 return {suppressed:true};
 }
 if(p.status==="closed")throw new SdrError("Campanha encerrada.",409);
 if(op.action==="approve"){
 await requireUnlocked(c,unit);
 if(!p.class_available||p.list_status!=="draft")throw new SdrError("Turma ou lista indisponível.",409);
 const prior=await c.query("select id,state from app_sdr_members where unit_id=$1 and campaign_id=$2 and contact_id=$3",[unit,p.id,x.id]);
 if(prior.rowCount)return {id:prior.rows[0].id,replayed:true};
 if(x.state!=="review")throw new SdrError("Contato não está elegível para revisão.",409);
 const denied=await liveEligibility(c,unit,x.phone);if(denied)throw new SdrError("Contato não elegível: "+denied,409);
 if((await c.query("select 1 from app_sdr_members where unit_id=$1 and phone=$2 and state<>'closed'",[unit,x.phone])).rowCount)throw new SdrError("Contato já vinculado a outra campanha.",409);
 if((await c.query("select 1 from app_sdr_members m join app_sdr_campaigns p on p.unit_id=m.unit_id and p.id=m.campaign_id where m.unit_id=$1 and m.phone=$2 and p.list_id=$3 and p.id<>$4",[unit,x.phone,p.list_id,p.id])).rowCount)throw new SdrError("Contato já preparado em campanha anterior desta lista.",409);
 const r=await c.query("insert into app_sdr_members(unit_id,campaign_id,contact_id,phone,permission_ref,approved_by) values($1,$2,$3,$4,$5,$6) returning id",[unit,p.id,x.id,x.phone,op.permissionRef,actor]);
 const m={id:r.rows[0].id,contact_id:x.id};
 await setState(c,unit,m,"ready","reviewed_permission");
 await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at) values($1,$2,'activation',now())",[unit,m.id]);
 return {id:m.id,replayed:false};
 }
 const m=await member(c,unit,p.id,x.id);
 if(op.action==="pauseContact"||op.action==="resumeContact"){
  if(m.state==="closed"||m.state==="qualified")throw new SdrError("Contato encerrado ou transferido.",409);
  if(op.action==="resumeContact"){
   await requireUnlocked(c,unit);
   if((await c.query("select 1 from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount)throw new SdrError("Verifique o envio manual pendente antes de retomar a IA.",409);
   if((await c.query("select 1 from app_sdr_dispatches where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount)throw new SdrError("Verifique o envio da IA antes de retomar.",409);
   if(await liveEligibility(c,unit,m.phone))throw new SdrError("Contato não elegível.",409);
   if(!p.class_available||p.list_status!=="draft"||x.state==="transferred")throw new SdrError("Turma indisponível ou contato transferido.",409);
   if(!m.human_paused)return {saved:true,resume:"already_active"};
   const restored=await restoreContactQueue(c,unit,m,p);
   await c.query("update app_sdr_members set human_paused=false,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
   return {saved:true,...restored,campaignRunning:p.status==="planning"&&p.autonomous};
  }
  if(!m.human_paused)await c.query("update app_sdr_members set human_paused=true,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
  return {saved:true};
 }
 const prior=await c.query("select kind,body,outcome,followup_hours from app_sdr_memory_events where member_id=$1 and request_id=$2",[m.id,op.requestId]);
 if(prior.rowCount){
 const e=prior.rows[0];if(e.kind!==(op.action==="note"?"note":"interaction")||e.body!==op.note||e.outcome!==(op.action==="record"?op.outcome:null)||e.followup_hours!==(op.action==="record"?op.followupHours:null))throw new SdrError("Solicitação já utilizada com dados diferentes.",409);
 return {replayed:true};
 }
 if(op.action==="note"){
 await c.query("insert into app_sdr_memory_events(unit_id,member_id,request_id,kind,body,actor_id) values($1,$2,$3,'note',$4,$5)",[unit,m.id,op.requestId,op.note,actor]);
 await c.query("update app_sdr_members set summary=$3,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id,op.note]);return {saved:true};
 }
 await requireUnlocked(c,unit);
 if((await c.query("select 1 from app_sdr_dispatches where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount||(await c.query("select 1 from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount)throw new SdrError("Confira o envio pendente antes de registrar o atendimento.",409);
 if(p.autonomous&&!m.human_paused)throw new SdrError("Pause a IA do contato antes de registrar atendimento manual.",409);
 if(p.status!=="planning"||m.state==="closed"||m.state==="qualified"||!p.class_available||p.list_status!=="draft")throw new SdrError("Atendimento indisponível nesta campanha.",409);
 if(await liveEligibility(c,unit,m.phone))throw new SdrError("Contato deixou de ser elegível. Revise ou encerre.",409);
 const job=await c.query("select id,kind from app_sdr_jobs where unit_id=$1 and member_id=$2 and state='review' for update",[unit,m.id]);
 if(!job.rowCount)throw new SdrError("Prepare um item vencido antes de registrar o atendimento.",409);
 const n=await c.query("select count(*)::int n from app_sdr_jobs where unit_id=$1 and member_id=$2 and kind='followup'",[unit,m.id]);
 if(!mayScheduleFollowup({outcome:op.outcome,scheduled:n.rows[0].n,max:p.max_followups,hours:op.followupHours}))throw new SdrError("Retorno incompatível ou limite de follow-ups atingido.",409);
 if(op.followupHours!==null){
 const due=await c.query(`select ((now()+make_interval(hours=>$1::int)) at time zone 'America/Sao_Paulo')::date<=class_date valid from app_course_attendances where id=$2 and unit_id=$3`,[op.followupHours,p.attendance_id,unit]);
 if(!due.rows[0]?.valid)throw new SdrError("Retorno após a data da turma.",409);
 }
 await c.query("insert into app_sdr_memory_events(unit_id,member_id,request_id,kind,body,outcome,followup_hours,actor_id) values($1,$2,$3,'interaction',$4,$5,$6,$7)",[unit,m.id,op.requestId,op.note,op.outcome,op.followupHours,actor]);
 await c.query("update app_sdr_dispatches set state='resolved',reason='manual_record_after_verification',completed_at=now() where unit_id=$1 and member_id=$2 and state='uncertain'",[unit,m.id]);
 await c.query("update app_sdr_jobs set state='done',completed_at=now(),reason='manual_record' where unit_id=$1 and id=$2",[unit,job.rows[0].id]);
 await setState(c,unit,m,nextOperationalState(op.outcome,op.followupHours),"manual_record");
 await c.query("update app_sdr_members set summary=$3,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id,op.note]);
 if(op.followupHours!==null)await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at) values($1,$2,'followup',now()+make_interval(hours=>$3::int))",[unit,m.id,op.followupHours]);
 return {saved:true,dispatchEnabled:false};
 });
}

// Cron only prepares internal review jobs. No external dispatch, model call or CRM mutation.
export async function prepareSdrDueJobs(){
 await ensureSdrOperations();
 const campaigns=await queryDb<{unit_id:string;id:string}>(`
 select p.unit_id,p.id from app_sdr_campaigns p
 join app_sdr_members m on m.campaign_id=p.id and m.unit_id=p.unit_id
 join app_sdr_jobs j on j.member_id=m.id and j.unit_id=m.unit_id
 where p.status='planning' and j.state='queued' and j.due_at<=now()
 and exists(select 1 from app_system_settings s where s.key='system_locked' and s.value='false')
 and not exists(select 1 from app_system_settings s where s.key='system_locked_unit:'||p.unit_id::text and s.value<>'false')
 group by p.unit_id,p.id order by min(j.due_at),p.id limit 40`);
 let prepared=0,cancelled=0,failed=0;
 for(const p of campaigns.rows){
  try{
   // tick does not use an operator identity; all eligibility and lock checks run inside the transaction.
   const result=await mutateSdrOperations(p.unit_id,"",{action:"tick",campaignId:p.id});
   prepared+=result.prepared??0;cancelled+=result.cancelled??0;
  }catch{failed++}
 }
 return {campaigns:campaigns.rowCount??0,prepared,cancelled,failed,dispatchEnabled:false};
}
