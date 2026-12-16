import {prepareSdrMedia} from "@/lib/server/sdr-media";
import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrAttendance,generateSdrDraft,getJob} from "@/lib/server/sdr-attendance";
import {unitLock,requireUnlocked} from "@/lib/server/sdr-operations";
import {assertOwned,state} from "@/lib/server/sdr-channel";
import {requestEvolution} from "@/lib/server/evolution-client";
import {automaticFollowup,confirmedProviderMessage,confirmedHistoryMessage} from "@/lib/sdr-autonomous";
import {effectiveSdrControl,sdrControlWindow,type SdrControl} from "@/lib/sdr-control";
import {readSdrControl} from "@/lib/server/sdr-control";
import {sdrCapacity,SDR_RETRY_LIMIT,sdrRetryDelay} from "@/lib/sdr-capacity";
import {redactOperationalText} from "@/lib/sdr-attendance";
import {sdrDecisionSchema,type SdrDecision} from "@/lib/sdr-intelligence";
async function finish(c:PoolClient,j:any,unit:string,jobId:string,decision:SdrDecision,outcome:string,body:string,policy:SdrControl){
 const count=await c.query("select count(*)::int n from app_sdr_jobs where unit_id=$1 and member_id=$2 and kind='followup'",[unit,j.member_id]);
 let hours=automaticFollowup(decision,j.kind,count.rows[0].n,j.max_followups,policy.firstFollowupHours);
 if(hours!==null){
  const due=await c.query("select ((now()+make_interval(hours=>$1::int)) at time zone 'America/Sao_Paulo')::date<=class_date valid from app_course_attendances where id=$2 and unit_id=$3",[hours,j.attendance_id,unit]);
  if(!due.rows[0]?.valid)hours=null;
 }
 const next=hours!==null?"followup":outcome;
 await c.query("update app_sdr_jobs set state='done',reason=$3,completed_at=now() where unit_id=$1 and id=$2",[unit,jobId,"auto_"+outcome]);
 await c.query("update app_sdr_members set state=$3,summary=$4,updated_at=now() where unit_id=$1 and id=$2",[unit,j.member_id,next,decision.summary]);
 await c.query("update app_sdr_list_contacts set state=$3,reason=$4 where unit_id=$1 and id=$2",[unit,j.contact_id,next,"auto_"+outcome]);
 await c.query("insert into app_sdr_memory_events(unit_id,member_id,request_id,kind,body,outcome,followup_hours) values($1,$2,$3,'interaction',$4,$5,$6)",[unit,j.member_id,randomUUID(),body,outcome,hours]);
 if(hours!==null)await c.query("insert into app_sdr_jobs(unit_id,member_id,kind,due_at) values($1,$2,'followup',now()+make_interval(hours=>$3::int))",[unit,j.member_id,hours]);
}
async function eligible(c:PoolClient,unit:string,jobId:string,requestId:string){
 await unitLock(c,unit);await requireUnlocked(c,unit);
 const j=await getJob(c,unit,jobId);
 if(!j.autonomous||j.human_paused)throw Error("paused");
 if((await c.query("select 1 from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 and media_status in ('pending','failed') limit 1",[unit,j.member_id])).rowCount)throw Error("media_pending");
 if((await c.query("select 1 from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,j.member_id])).rowCount)throw Error("manual_pending");
 const r=await c.query("select d.decision,d.source_refs,d.context_snapshot from app_sdr_response_drafts d join app_sdr_members m on m.id=d.member_id and m.unit_id=d.unit_id where d.unit_id=$1 and d.job_id=$2 and d.request_id=$3 and d.status='complete' and d.member_revision=m.updated_at",[unit,jobId,requestId]);
 if(!r.rowCount)throw Error("stale");
 const snapshot=r.rows[0].context_snapshot;
 if(!snapshot||snapshot.course!==j.course_name||snapshot.price!==j.price||snapshot.city!==j.city||snapshot.state!==j.class_state||snapshot.date!==j.class_date)throw Error("course_changed");
 const refs=(r.rows[0].source_refs??[]).map((x:{id:string})=>x.id);
 if(refs.length){
  const valid=await c.query("select count(*)::int n from app_sdr_knowledge where unit_id=$1 and id=any($2::uuid[]) and status='published'",[unit,refs]);
  if(valid.rows[0].n!==refs.length)throw Error("knowledge_changed");
 }
 const decision=sdrDecisionSchema.parse(r.rows[0].decision);
 return {j,decision};
}
async function handoff(c:PoolClient,unit:string,j:any,decision:SdrDecision){
 // Reuse a single compatible, unassigned CRM record; do not overwrite other courses or owners.
 const recent=await c.query("select body from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 order by received_at desc,id desc limit 1",[unit,j.member_id]);
 const context=["Encaminhamento SDR WhatsApp", "Curso: "+j.course_name+" | Turma: "+j.city+"/"+j.class_state+" · "+j.class_date,
 "Valor cadastrado: R$ "+j.price, "Resumo da IA: "+redactOperationalText(decision.summary,j.full_name),
 ...(recent.rowCount?["Última solicitação: "+redactOperationalText(recent.rows[0].body,j.full_name).slice(0,500)]:[]),
 "Próximo passo: consultor assumir a negociação e confirmar condições comerciais."].join("\n");
 const matches=await c.query("select id,attendance_id,course_id,stage,created_by,shared_queue from app_leads where unit_id=$1 and (regexp_replace(phone,'[^0-9]','','g') in ($2,$3) or regexp_replace(coalesce(phone2,''),'[^0-9]','','g') in ($2,$3)) for update",[unit,j.phone,j.phone.slice(2)]);
 if(matches.rows.length>1)return null;
 const lead=matches.rows[0];
 if(lead){
  if(lead.stage==="Matriculado"||(lead.created_by&&!lead.shared_queue)||(lead.attendance_id&&lead.attendance_id!==j.attendance_id)||(lead.course_id&&lead.course_id!==j.course_id))return null;
  await c.query("update app_leads set shared_queue=true,attendance_id=coalesce(attendance_id,$3),course_id=coalesce(course_id,$4),course_name_snapshot=coalesce(course_name_snapshot,$5),course_value_snapshot=coalesce(course_value_snapshot,$6),observations=concat_ws(E'\\n\\n',nullif(observations,''),$7::text),first_contact_at=coalesce(first_contact_at,now()),stage=case when stage in ('Novo lead','Em contato') then 'Qualificado' else stage end,pipeline_column_id=case when stage in ('Novo lead','Em contato') then coalesce((select id from app_pipeline_columns where unit_id=$1 and pipeline_type='leads' and semantic_stage='Qualificado' order by position limit 1),pipeline_column_id) else pipeline_column_id end,updated_at=now() where unit_id=$1 and id=$2",[unit,lead.id,j.attendance_id,j.course_id,j.course_name,j.price,context]);
  return lead.id as string;
 }
 const inserted=await c.query("insert into app_leads(unit_id,attendance_id,full_name,phone,city,course_id,course_name_snapshot,course_value_snapshot,acquisition_channel_name_snapshot,observations,shared_queue,stage,first_contact_at,pipeline_column_id) values($1,$2,$3,$4,$5,$6,$7,$8,'SDR WhatsApp',$9,true,'Qualificado',now(),(select id from app_pipeline_columns where unit_id=$1 and pipeline_type='leads' and semantic_stage='Qualificado' order by position limit 1)) returning id",[unit,j.attendance_id,j.full_name,j.phone,j.city+" - "+j.class_state,j.course_id,j.course_name,j.price,context]);
 return inserted.rows[0].id as string;
}
let schedulerSchema:Promise<void>|null=null;
export function ensureSdrScheduler(){
 return schedulerSchema??=(async()=>{
 await ensureSdrAttendance();
 await ensureRuntimeSchema("sdr-scheduler-v1",`
 create table if not exists app_sdr_worker_state(
  unit_id uuid primary key references app_units(id),lease uuid,lease_until timestamptz,
  last_started_at timestamptz,last_finished_at timestamptz,channel_state text,
  processed integer not null default 0,sent integer not null default 0,handoff integer not null default 0,
  failed integer not null default 0,limited integer not null default 0);
 create index if not exists app_sdr_dispatch_hourly on app_sdr_dispatches(unit_id,created_at) where state in ('reserved','sent','uncertain','resolved');
 `);
 })().catch(e=>{schedulerSchema=null;throw e});
}
const zero=()=>({processed:0,sent:0,handoff:0,failed:0,limited:0});
type Counts=ReturnType<typeof zero>;
async function assertLease(c:PoolClient,unit:string,lease:string){
 const r=await c.query("select 1 from app_sdr_worker_state where unit_id=$1 and lease=$2 and lease_until>now() for share",[unit,lease]);
 if(!r.rowCount)throw Error("worker_lease_lost");
}
async function hasCapacity(c:PoolClient,unit:string,limit:number){
 const r=await c.query("select count(*)::int n from app_sdr_dispatches where unit_id=$1 and ((state in ('reserved','sent','uncertain','resolved') and created_at>now()-interval '1 hour') or handoff_ack_attempt_at>now()-interval '1 hour')",[unit]);
 return r.rows[0].n<limit;
}
// Pace proactive work using the durable outbound ledger, never a process-local timer.
async function hasProactiveGap(c:PoolClient,unit:string,minutes:number,exceptJob:string|null=null){
 if(minutes===0)return true;
 const r=await c.query(`select not exists(select 1 from app_sdr_dispatches d
 where d.unit_id=$1 and ($3::uuid is null or d.job_id<>$3::uuid)
 and ((d.state in ('reserved','sent','uncertain','resolved') and greatest(d.created_at,coalesce(d.completed_at,d.created_at))>now()-make_interval(mins=>$2::int))
 or d.handoff_ack_attempt_at>now()-make_interval(mins=>$2::int))) available`,[unit,minutes,exceptJob]);
 return r.rows[0]?.available===true;
}
// One provider POST only. If its result is ambiguous, reconcile by reading
// the exact chat's recent history; never send again to obtain confirmation.
async function sendOnce(name:string,phone:string,body:string,payload:unknown){
 const started=Date.now();
 try{
  const response=await requestEvolution("/message/sendText/"+encodeURIComponent(name),{method:"POST",body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
  const id=confirmedProviderMessage(response);if(id)return id;
 }catch{/* Ambiguous result: read-only reconciliation, no second send. */}
 try{
  const raw=await requestEvolution("/chat/findMessages/"+encodeURIComponent(name),{method:"POST",body:JSON.stringify({where:{key:{remoteJid:phone+"@s.whatsapp.net"}},limit:20,offset:0,sort:{messageTimestamp:"desc"}}),signal:AbortSignal.timeout(5000)});
  const id=confirmedHistoryMessage(raw,phone,body,started);if(id)return id;
 }catch{/* Remain uncertain. */}
 throw Error("unconfirmed_provider");
}
const HANDOFF_ACK="Seu atendimento foi encaminhado à equipe comercial da Star Profissões. Um consultor poderá dar continuidade e esclarecer suas dúvidas por aqui ou pelo canal de atendimento da escola.";
// The CRM transfer commits first. A separate one-shot reservation protects the
// confirmation from duplication, including a crash or ambiguous provider response.
async function confirmHandoff(unit:string,jobId:string,lease:string){
 let attempted=false;
 const blocked=async(reason:string)=>{await queryDb("update app_sdr_dispatches set handoff_ack_state='not_sent',handoff_ack_reason=$3,handoff_ack_completed_at=now() where unit_id=$1 and job_id=$2 and handoff_ack_state in ('pending','reserved')",[unit,jobId,reason]);return false};
 async function check(c:PoolClient,phase:"pending"|"reserved"){
  await unitLock(c,unit);await requireUnlocked(c,unit);await assertLease(c,unit,lease);
  const {settings:policy}=await readSdrControl(unit,c);
  if(!sdrControlWindow(new Date(),policy)||!await hasCapacity(c,unit,policy.hourlyAttempts+(phase==="reserved"?1:0)))throw Error("policy_limit");
  const r=await c.query(`select d.handoff_ack_body body,m.phone,ch.session_name
   from app_sdr_dispatches d join app_sdr_members m on m.id=d.member_id and m.unit_id=d.unit_id
   join app_sdr_list_contacts x on x.id=m.contact_id and x.unit_id=m.unit_id
   join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
   join app_sdr_whatsapp_connections ch on ch.unit_id=m.unit_id
   join app_leads l on l.id=x.crm_lead_id and l.unit_id=x.unit_id
   where d.unit_id=$1 and d.job_id=$2 and d.state='handoff' and d.handoff_ack_state=$3
   and m.state='qualified' and not m.human_paused and x.state='transferred' and p.status='planning' and p.autonomous
   and ch.enabled and ch.webhook_configured_at is not null and l.shared_queue and l.stage<>'Matriculado'
   and not exists(select 1 from app_sdr_suppressions s where s.unit_id=m.unit_id and s.phone=m.phone)
   and not exists(select 1 from app_sdr_inbound_messages i where i.unit_id=m.unit_id and i.member_id=m.id and i.created_at>d.completed_at)
   for update of d,m for share of ch,l`,[unit,jobId,phase]);
  if(!r.rowCount)throw Error("handoff_changed");
  const row=r.rows[0];await assertOwned(c,unit,row.session_name);return row;
 }
 try{
  await withTransaction(async c=>{
   await check(c,"pending");
   await c.query("update app_sdr_dispatches set handoff_ack_state='reserved',handoff_ack_attempt_at=now() where unit_id=$1 and job_id=$2",[unit,jobId]);
  });
  return await withTransaction(async c=>{
   const row=await check(c,"reserved");
   if(await state(row.session_name,5000)!=="connected")throw Error("disconnected");
   const payload=process.env.EVOLUTION_TEXT_PAYLOAD_MODE==="legacy"?{number:row.phone,textMessage:{text:row.body}}:{number:row.phone,text:row.body};
   attempted=true;
   const providerId=await sendOnce(row.session_name,row.phone,row.body,payload);
   await c.query("update app_sdr_dispatches set handoff_ack_state='sent',handoff_ack_provider_id=$3,handoff_ack_completed_at=now() where unit_id=$1 and job_id=$2",[unit,jobId,providerId]);
   return true;
  });
 }catch(e){
  if(attempted){
   await queryDb("update app_sdr_dispatches set handoff_ack_state='uncertain',handoff_ack_reason='verify_before_retry',handoff_ack_completed_at=now() where unit_id=$1 and job_id=$2 and handoff_ack_state='reserved'",[unit,jobId]).catch(()=>undefined);
   return false;
  }
  // Even a quota or disconnect must not undo the transfer. Show the consultant
  // that a confirmation was not sent; never schedule a delayed surprise message.
  return blocked(e instanceof Error&&["policy_limit","handoff_changed","disconnected"].includes(e.message)?e.message:"not_attempted").catch(()=>false);
 }
}
async function processOne(item:{unit_id:string;id:string;message:string},lease:string){
 const unit=item.unit_id,jobId=item.id,requestId=randomUUID(),token=randomUUID();
 let reserved=false,attempted=false;
 try{
  if(await prepareSdrMedia(unit,jobId,lease)==="wait")return {processed:1,sent:0,handoff:0,failed:0,limited:0};
  await generateSdrDraft({unit,actor:null,jobId,requestId,message:item.message});
  const result=await withTransaction(async c=>{
   const {j,decision}=await eligible(c,unit,jobId,requestId);
   await assertLease(c,unit,lease);
   const {settings:policy}=await readSdrControl(unit,c);
   if(!sdrControlWindow(new Date(),policy))return "limited";
   if(decision.action==="close"||decision.action==="handoff"){
    const lead=decision.action==="handoff"?await handoff(c,unit,j,decision):null;
    const outcome=decision.action==="handoff"?"qualified":"closed";
    const insert=await c.query("insert into app_sdr_dispatches(job_id,unit_id,member_id,request_id,token,state,reason,completed_at) values($1,$2,$3,$4,$5,$6,$7,now()) on conflict do nothing returning job_id",[jobId,unit,j.member_id,requestId,token,decision.action==="handoff"?"handoff":"closed",lead?"crm:"+lead:decision.action==="handoff"?"manual_handoff_required":"agent_closed"]);
    if(!insert.rowCount)return "skipped";
    if(decision.action==="close"&&j.kind==="inbound")await c.query("insert into app_sdr_suppressions(unit_id,phone,reason) values($1,$2,'agent_closed_inbound') on conflict do nothing",[unit,j.phone]);
    if(lead)await c.query("update app_sdr_list_contacts set crm_lead_id=$3 where unit_id=$1 and id=$2",[unit,j.contact_id,lead]);
    await finish(c,j,unit,jobId,decision,outcome,lead?"Transferido ao CRM: "+decision.summary:decision.summary,policy);
    if(lead){
     await c.query("update app_sdr_list_contacts set state='transferred',reason='auto_handoff' where unit_id=$1 and id=$2",[unit,j.contact_id]);
     await c.query("update app_sdr_dispatches set handoff_ack_state='pending',handoff_ack_body=$3 where unit_id=$1 and job_id=$2",[unit,jobId,HANDOFF_ACK]);
    }
    return decision.action==="handoff"?(lead?"handoff":"handoff_manual"):"closed";
   }
   const ch=await c.query("select session_name from app_sdr_whatsapp_connections where unit_id=$1 and enabled and webhook_configured_at is not null for share",[unit]);
   if(!ch.rowCount)return "skipped";
   await assertOwned(c,unit,ch.rows[0].session_name);
   // Worker preflight already checked state; recheck fresh immediately before provider send.
   if(!await hasCapacity(c,unit,policy.hourlyAttempts))return "limited";
   if(j.kind!=="inbound"&&!await hasProactiveGap(c,unit,policy.minProactiveIntervalMinutes??0))return "limited";
   const r=await c.query("insert into app_sdr_dispatches(job_id,unit_id,member_id,request_id,token,state,body) values($1,$2,$3,$4,$5,'reserved',$6) on conflict do nothing returning job_id",[jobId,unit,j.member_id,requestId,token,decision.reply]);
   return r.rowCount?"reserved":"skipped";
  });
  if(result==="handoff"){
   const confirmed=await confirmHandoff(unit,jobId,lease);
   return {processed:1,sent:confirmed?1:0,handoff:1,failed:0,limited:0};
  }
  if(result!=="reserved")return {processed:1,sent:0,handoff:result==="handoff_manual"?1:0,failed:0,limited:result==="limited"?1:0};
  reserved=true;
  // Reservation is durable before contacting the provider. Recheck under the same unit lock used by inbound/pause.
  const sent=await withTransaction(async c=>{
   const {j,decision}=await eligible(c,unit,jobId,requestId);
   const ledger=await c.query("select 1 from app_sdr_dispatches where job_id=$1 and token=$2 and state='reserved' for update",[jobId,token]);
   if(!ledger.rowCount)throw Error("reservation_lost");
   await assertLease(c,unit,lease);
   const {settings:policy}=await readSdrControl(unit,c);
   if(!sdrControlWindow(new Date(),policy)||!await hasCapacity(c,unit,policy.hourlyAttempts+1))throw Error("policy_changed");
   if(j.kind!=="inbound"&&!await hasProactiveGap(c,unit,policy.minProactiveIntervalMinutes??0,jobId))throw Error("policy_changed");
   const ch=await c.query("select session_name from app_sdr_whatsapp_connections where unit_id=$1 and enabled and webhook_configured_at is not null for share",[unit]);
   if(!ch.rowCount)throw Error("channel_missing");
   const name=ch.rows[0].session_name;
   await assertOwned(c,unit,name);
   if(await state(name,5000)!=="connected")throw Error("disconnected");
   const payload=process.env.EVOLUTION_TEXT_PAYLOAD_MODE==="legacy"?{number:j.phone,textMessage:{text:decision.reply}}:{number:j.phone,text:decision.reply};
   attempted=true;
   const providerId=await sendOnce(name,j.phone,decision.reply,payload);
   await c.query("update app_sdr_dispatches set state='sent',provider_id=$2,completed_at=now() where job_id=$1",[jobId,providerId]);
   await finish(c,j,unit,jobId,decision,j.kind==="activation"?"contacted":"conversation",decision.reply,policy);
   return true;
  });
  return {processed:1,sent:sent?1:0,handoff:0,failed:0,limited:0};
 }catch(e){
  if(reserved&&attempted)await queryDb("update app_sdr_dispatches set state='uncertain',reason='verify_before_retry',completed_at=now() where job_id=$1 and token=$2 and state='reserved'",[jobId,token]).catch(()=>undefined);
  else if(reserved)await queryDb("delete from app_sdr_dispatches where job_id=$1 and token=$2 and state='reserved'",[jobId,token]).catch(()=>undefined);
  if(!attempted&&e instanceof Error&&e.message==="policy_changed")return {processed:1,sent:0,handoff:0,failed:0,limited:1};
  const known=["disconnected","channel_missing","reservation_lost","media_pending","unconfirmed_provider","policy_changed"];
  const reason=attempted?"verify_before_retry":e instanceof Error&&known.includes(e.message)?e.message:"worker_processing_failed";
  await queryDb("update app_sdr_jobs set reason=$3 where unit_id=$1 and id=$2 and state='review'",[unit,jobId,reason]).catch(()=>undefined);
  return {processed:1,sent:0,handoff:0,failed:1,limited:0};
 }
}

export async function runSdrAutonomous(){
 await ensureSdrScheduler();
 await queryDb("update app_sdr_dispatches set state='uncertain',reason='interrupted',completed_at=now() where state='reserved' and created_at<now()-interval '3 minutes'");
 await queryDb("update app_sdr_dispatches set handoff_ack_state=case when handoff_ack_state='reserved' then 'uncertain' else 'not_sent' end,handoff_ack_reason='interrupted',handoff_ack_completed_at=now() where handoff_ack_state in ('pending','reserved') and coalesce(handoff_ack_attempt_at,completed_at)<now()-interval '3 minutes'");
 await queryDb("update app_sdr_manual_messages set state='uncertain',reason='interrupted',completed_at=now() where state='reserved' and created_at<now()-interval '3 minutes'");
 const config=sdrCapacity(process.env),total=zero();

 // Prefer least recently served units, so new or busy units cannot starve the others.
 const units=await queryDb<{unit_id:string;session_name:string;settings:unknown}>(`
 select ch.unit_id,ch.session_name,prefs.settings from app_sdr_whatsapp_connections ch
 left join app_sdr_control prefs on prefs.unit_id=ch.unit_id
 left join app_sdr_worker_state w on w.unit_id=ch.unit_id
 where ch.enabled and ch.webhook_configured_at is not null
 and (w.lease_until is null or w.lease_until<now())
 and exists(select 1 from app_system_settings s where s.key='system_locked' and s.value='false')
 and not exists(select 1 from app_system_settings s where s.key='system_locked_unit:'||ch.unit_id::text and s.value<>'false')
 and exists(select 1 from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
 left join app_sdr_worker_retries r on r.job_id=j.id
 where j.unit_id=ch.unit_id and j.state='review' and p.status='planning' and p.autonomous and not m.human_paused and m.state not in ('closed','qualified')
 and not coalesce(r.needs_review,false) and (r.next_attempt_at is null or r.next_attempt_at<=now())
 and not exists(select 1 from app_sdr_dispatches d where d.job_id=j.id or (d.unit_id=j.unit_id and d.member_id=m.id and d.state in ('reserved','uncertain')))
 and not exists(select 1 from app_sdr_manual_messages h where h.unit_id=m.unit_id and h.member_id=m.id and h.state in ('reserved','uncertain')))
 order by w.last_started_at nulls first,ch.unit_id`);
 const runnable=units.rows.filter(u=>sdrControlWindow(new Date(),effectiveSdrControl(u.settings,process.env))).slice(0,config.unitWorkers);
 const started=Date.now();
 await Promise.all(runnable.map(async u=>{
  const lease=randomUUID(),counts=zero();
  const claimed=await queryDb(`insert into app_sdr_worker_state(unit_id,lease,lease_until,last_started_at,channel_state)
   values($1,$2,now()+interval '2 minutes',now(),'checking')
   on conflict(unit_id) do update set lease=excluded.lease,lease_until=excluded.lease_until,last_started_at=now(),channel_state='checking'
   where app_sdr_worker_state.lease_until is null or app_sdr_worker_state.lease_until<now() returning unit_id`,[u.unit_id,lease]);
  if(!claimed.rowCount)return;
  let channelState="connected";
  try{
   // Check the connection once before spending model tokens; ownership is rechecked at dispatch.
   try{
    await withTransaction(async c=>{await unitLock(c,u.unit_id);await requireUnlocked(c,u.unit_id);await assertOwned(c,u.unit_id,u.session_name)});
    if(await state(u.session_name,5000)!=="connected"){channelState="disconnected";return}
   }catch{channelState="unavailable";return}
   for(let n=0;n<config.perUnitCycle;n++){
    const {settings:policy}=await readSdrControl(u.unit_id);
    if(n>=policy.perUnitCycle||!sdrControlWindow(new Date(),policy))break;
    // Leave sufficient time for model and provider calls before the cron timeout.
    if(n>0&&Date.now()-started>20000)break;
    const candidates=await queryDb<{unit_id:string;id:string;message:string}>(`
     select j.unit_id,j.id,case when j.kind='inbound' then coalesce((select body from app_sdr_inbound_messages i where i.unit_id=m.unit_id and i.member_id=m.id order by i.received_at desc,i.id desc limit 1),'') else '' end message
     from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
     join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
     left join app_sdr_worker_retries r on r.job_id=j.id
     where j.unit_id=$1 and j.state='review' and p.status='planning' and p.autonomous and not m.human_paused and m.state not in ('closed','qualified')
     and not coalesce(r.needs_review,false) and (r.next_attempt_at is null or r.next_attempt_at<=now())
     and not exists(select 1 from app_sdr_dispatches d where d.job_id=j.id or (d.unit_id=j.unit_id and d.member_id=m.id and d.state in ('reserved','uncertain')))
     and not exists(select 1 from app_sdr_manual_messages h where h.unit_id=m.unit_id and h.member_id=m.id and h.state in ('reserved','uncertain'))
     and not exists(select 1 from app_sdr_response_drafts d where d.job_id=j.id and d.created_at>now()-interval '90 seconds')
     and (j.kind='inbound' or ((select count(*) from app_sdr_dispatches d where d.unit_id=j.unit_id and ((d.state in ('reserved','sent','uncertain','resolved') and d.created_at>now()-interval '1 hour') or d.handoff_ack_attempt_at>now()-interval '1 hour'))<$2
      and ($3::int=0 or not exists(select 1 from app_sdr_dispatches d where d.unit_id=j.unit_id
       and ((d.state in ('reserved','sent','uncertain','resolved') and greatest(d.created_at,coalesce(d.completed_at,d.created_at))>now()-make_interval(mins=>$3::int))
        or d.handoff_ack_attempt_at>now()-make_interval(mins=>$3::int))))))
     order by case j.kind when 'inbound' then 0 when 'followup' then 1 else 2 end,j.due_at,j.id limit 1`,[u.unit_id,policy.hourlyAttempts,policy.minProactiveIntervalMinutes??0]);
    const item=candidates.rows[0];if(!item)break;
    const r=await processOne(item,lease);
    for(const k of Object.keys(counts) as (keyof Counts)[])counts[k]+=r[k];
    if(r.failed){
     // Do not retry uncertain sends; ledger excludes them independently.
     const prior=await queryDb("select attempts from app_sdr_worker_retries where job_id=$1",[item.id]);
     const attempts=(prior.rows[0]?.attempts??0)+1;
     await queryDb(`insert into app_sdr_worker_retries(job_id,unit_id,attempts,next_attempt_at,needs_review)
      values($1,$2,$3,now()+make_interval(mins=>$4),$5)
      on conflict(job_id) do update set attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,needs_review=excluded.needs_review,updated_at=now()`,[item.id,u.unit_id,attempts,sdrRetryDelay(attempts),attempts>=SDR_RETRY_LIMIT]);
    }
    if(r.limited)break;
   }
  }catch{counts.failed++}
  finally{
   await queryDb(`update app_sdr_worker_state set lease=null,lease_until=null,last_finished_at=now(),channel_state=$3,
    processed=$4,sent=$5,handoff=$6,failed=$7,limited=$8 where unit_id=$1 and lease=$2`,[u.unit_id,lease,channelState,counts.processed,counts.sent,counts.handoff,counts.failed,counts.limited]).catch(()=>undefined);
   for(const k of Object.keys(total) as (keyof Counts)[])total[k]+=counts[k];
  }
 }));
 return {...total,units:runnable.length};
}
