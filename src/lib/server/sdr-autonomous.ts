import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import {queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrAttendance,generateSdrDraft,getJob} from "@/lib/server/sdr-attendance";
import {unitLock,requireUnlocked} from "@/lib/server/sdr-operations";
import {assertOwned,state} from "@/lib/server/sdr-channel";
import {requestEvolution} from "@/lib/server/evolution-client";
import {automaticFollowup,inSdrSendWindow,confirmedProviderMessage} from "@/lib/sdr-autonomous";
import {sdrDecisionSchema,type SdrDecision} from "@/lib/sdr-intelligence";
async function finish(c:PoolClient,j:any,unit:string,jobId:string,decision:SdrDecision,outcome:string,body:string){
 const count=await c.query("select count(*)::int n from app_sdr_jobs where unit_id=$1 and member_id=$2 and kind='followup'",[unit,j.member_id]);
 let hours=automaticFollowup(decision,j.kind,count.rows[0].n,j.max_followups);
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
 const matches=await c.query("select id,attendance_id,course_id,stage,created_by,shared_queue from app_leads where unit_id=$1 and (regexp_replace(phone,'[^0-9]','','g') in ($2,$3) or regexp_replace(coalesce(phone2,''),'[^0-9]','','g') in ($2,$3)) for update",[unit,j.phone,j.phone.slice(2)]);
 if(matches.rows.length>1)return null;
 const lead=matches.rows[0];
 if(lead){
  if(lead.stage==="Matriculado"||(lead.created_by&&!lead.shared_queue)||(lead.attendance_id&&lead.attendance_id!==j.attendance_id)||(lead.course_id&&lead.course_id!==j.course_id))return null;
  await c.query("update app_leads set shared_queue=true,attendance_id=coalesce(attendance_id,$3),course_id=coalesce(course_id,$4),course_name_snapshot=coalesce(course_name_snapshot,$5),course_value_snapshot=coalesce(course_value_snapshot,$6),updated_at=now() where unit_id=$1 and id=$2",[unit,lead.id,j.attendance_id,j.course_id,j.course_name,j.price]);
  return lead.id as string;
 }
 const inserted=await c.query("insert into app_leads(unit_id,attendance_id,full_name,phone,city,course_id,course_name_snapshot,course_value_snapshot,acquisition_channel_name_snapshot,observations,shared_queue,stage,first_contact_at,pipeline_column_id) values($1,$2,$3,$4,$5,$6,$7,$8,'SDR WhatsApp',$9,true,'Qualificado',now(),(select id from app_pipeline_columns where unit_id=$1 and pipeline_type='leads' and semantic_stage='Qualificado' order by position limit 1)) returning id",[unit,j.attendance_id,j.full_name,j.phone,j.city+" - "+j.class_state,j.course_id,j.course_name,j.price,"SDR: "+decision.summary]);
 return inserted.rows[0].id as string;
}
export async function runSdrAutonomous(){
 await ensureSdrAttendance();
 // An abandoned reservation may have reached the provider. Never replay it.
 await queryDb("update app_sdr_dispatches set state='uncertain',reason='interrupted',completed_at=now() where state='reserved' and created_at<now()-interval '3 minutes'");
 await queryDb("update app_sdr_manual_messages set state='uncertain',reason='interrupted',completed_at=now() where state='reserved' and created_at<now()-interval '3 minutes'");
 const candidates=await queryDb<{unit_id:string;id:string;message:string}>(`
 select j.unit_id,j.id,case when j.kind='inbound' then coalesce((select body from app_sdr_inbound_messages i where i.unit_id=m.unit_id and i.member_id=m.id order by i.received_at desc,i.id desc limit 1),'') else '' end message
 from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
 join app_sdr_whatsapp_connections ch on ch.unit_id=j.unit_id and ch.enabled and ch.webhook_configured_at is not null
 where j.state='review' and p.status='planning' and p.autonomous and not m.human_paused and m.state not in ('closed','qualified')
 and exists(select 1 from app_system_settings s where s.key='system_locked' and s.value='false')
 and not exists(select 1 from app_system_settings s where s.key='system_locked_unit:'||j.unit_id::text and s.value<>'false')
 and not exists(select 1 from app_sdr_dispatches d where d.job_id=j.id or (d.unit_id=j.unit_id and d.member_id=m.id and d.state in ('reserved','uncertain')))
 and not exists(select 1 from app_sdr_manual_messages h where h.unit_id=m.unit_id and h.member_id=m.id and h.state in ('reserved','uncertain'))
 and not exists(select 1 from app_sdr_response_drafts d where d.job_id=j.id and d.created_at>now()-interval '90 seconds')
 order by case when j.kind='inbound' then 0 else 1 end,j.due_at,j.id limit 1`);
 if(!inSdrSendWindow(new Date())||!candidates.rowCount)return {processed:0,sent:0,handoff:0,failed:0};
 const item=candidates.rows[0],unit=item.unit_id,jobId=item.id,requestId=randomUUID(),token=randomUUID();
 let reserved=false,attempted=false;
 try{
  await generateSdrDraft({unit,actor:null,jobId,requestId,message:item.message});
  const result=await withTransaction(async c=>{
   const {j,decision}=await eligible(c,unit,jobId,requestId);
   if(decision.action==="close"||decision.action==="handoff"){
    const lead=decision.action==="handoff"?await handoff(c,unit,j,decision):null;
    const outcome=decision.action==="handoff"?"qualified":"closed";
    const insert=await c.query("insert into app_sdr_dispatches(job_id,unit_id,member_id,request_id,token,state,reason,completed_at) values($1,$2,$3,$4,$5,$6,$7,now()) on conflict do nothing returning job_id",[jobId,unit,j.member_id,requestId,token,decision.action==="handoff"?"handoff":"closed",lead?"crm:"+lead:decision.action==="handoff"?"manual_handoff_required":"agent_closed"]);
    if(!insert.rowCount)return "skipped";
    if(decision.action==="close"&&j.kind==="inbound")await c.query("insert into app_sdr_suppressions(unit_id,phone,reason) values($1,$2,'agent_closed_inbound') on conflict do nothing",[unit,j.phone]);
    if(lead)await c.query("update app_sdr_list_contacts set crm_lead_id=$3 where unit_id=$1 and id=$2",[unit,j.contact_id,lead]);
    await finish(c,j,unit,jobId,decision,outcome,lead?"Transferido ao CRM: "+decision.summary:decision.summary);
    if(lead)await c.query("update app_sdr_list_contacts set state='transferred',reason='auto_handoff' where unit_id=$1 and id=$2",[unit,j.contact_id]);
    return decision.action==="handoff"?"handoff":"closed";
   }
   const ch=await c.query("select session_name from app_sdr_whatsapp_connections where unit_id=$1 and enabled and webhook_configured_at is not null for share",[unit]);
   if(!ch.rowCount)return "skipped";
   await assertOwned(c,unit,ch.rows[0].session_name);
   if(await state(ch.rows[0].session_name)!=="connected")return "skipped";
   const r=await c.query("insert into app_sdr_dispatches(job_id,unit_id,member_id,request_id,token,state,body) values($1,$2,$3,$4,$5,'reserved',$6) on conflict do nothing returning job_id",[jobId,unit,j.member_id,requestId,token,decision.reply]);
   return r.rowCount?"reserved":"skipped";
  });
  if(result!=="reserved")return {processed:1,sent:0,handoff:result==="handoff"?1:0,failed:0};
  reserved=true;
  // Reservation is durable before contacting the provider. Recheck under the same unit lock used by inbound/pause.
  const sent=await withTransaction(async c=>{
   const {j,decision}=await eligible(c,unit,jobId,requestId);
   const ledger=await c.query("select 1 from app_sdr_dispatches where job_id=$1 and token=$2 and state='reserved' for update",[jobId,token]);
   if(!ledger.rowCount)throw Error("reservation_lost");
   if(!inSdrSendWindow(new Date()))throw Error("outside_window");
   const ch=await c.query("select session_name from app_sdr_whatsapp_connections where unit_id=$1 and enabled and webhook_configured_at is not null for share",[unit]);
   if(!ch.rowCount)throw Error("channel_missing");
   const name=ch.rows[0].session_name;
   await assertOwned(c,unit,name);
   if(await state(name)!=="connected")throw Error("disconnected");
   const payload=process.env.EVOLUTION_TEXT_PAYLOAD_MODE==="legacy"?{number:j.phone,textMessage:{text:decision.reply}}:{number:j.phone,text:decision.reply};
   attempted=true;
   const response=await requestEvolution("/message/sendText/"+encodeURIComponent(name),{method:"POST",body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
   const providerId=confirmedProviderMessage(response);
   if(!providerId)throw Error("unconfirmed_provider");
   await c.query("update app_sdr_dispatches set state='sent',provider_id=$2,completed_at=now() where job_id=$1",[jobId,providerId]);
   await finish(c,j,unit,jobId,decision,j.kind==="activation"?"contacted":"conversation",decision.reply);
   return true;
  });
  return {processed:1,sent:sent?1:0,handoff:0,failed:0};
 }catch{
  if(reserved&&attempted)await queryDb("update app_sdr_dispatches set state='uncertain',reason='verify_before_retry',completed_at=now() where job_id=$1 and token=$2 and state='reserved'",[jobId,token]).catch(()=>undefined);
  else if(reserved)await queryDb("delete from app_sdr_dispatches where job_id=$1 and token=$2 and state='reserved'",[jobId,token]).catch(()=>undefined);
  return {processed:1,sent:0,handoff:0,failed:1};
 }
}
