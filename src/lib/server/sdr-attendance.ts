import {ensureSdrInbound} from "@/lib/server/sdr-inbound";
import type {PoolClient} from "pg";
import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrOperations,unitLock,requireUnlocked,campaign,liveEligibility} from "@/lib/server/sdr-operations";
import {modelDecision,type Source} from "@/lib/server/sdr-intelligence";
import {stopDecision} from "@/lib/sdr-intelligence";
import {redactOperationalText,constrainOperationalDecision} from "@/lib/sdr-attendance";
import {SdrError} from "@/lib/server/sdr";
let schema:Promise<void>|null=null;
export function ensureSdrAttendance(){
 return schema??=(async()=>{
 await ensureSdrInbound();
 await ensureRuntimeSchema("sdr-attendance-v2",`
 create table if not exists app_sdr_response_drafts(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),
 job_id uuid not null references app_sdr_jobs(id),member_id uuid not null,request_id uuid not null,
 actor_id uuid references app_users(id),context_message text not null default '',
 member_revision timestamptz not null,status text not null check(status in ('pending','complete','failed','stale')),
 decision jsonb,source_refs jsonb not null default '[]',created_at timestamptz not null default now(),completed_at timestamptz,
 unique(unit_id,request_id),foreign key(unit_id,member_id) references app_sdr_members(unit_id,id));
 alter table app_sdr_response_drafts add column if not exists context_snapshot jsonb;
 create unique index if not exists app_sdr_response_draft_pending on app_sdr_response_drafts(job_id) where status='pending';
 create index if not exists app_sdr_response_drafts_job on app_sdr_response_drafts(unit_id,job_id,created_at desc);
 `);
 })().catch(e=>{schema=null;throw e});
}
export async function getSdrAttendance(unit:string,page:number){
 await ensureSdrAttendance();
 const [items,total,lock]=await Promise.all([
 queryDb(`select j.id,j.kind,j.due_at,j.state,p.id campaign_id,l.name campaign_name,x.id contact_id,x.full_name,x.phone,m.summary,m.state member_state,co.name course_name,a.class_date::text,
 coalesce(d.status,'none') draft_status,coalesce(w.needs_review,false) worker_needs_review,coalesce(w.attempts,0) worker_attempts,w.next_attempt_at,m.human_paused,ledger.state dispatch_state,d.decision,d.context_message,d.source_refs,d.created_at draft_created_at,
 (select body from app_sdr_inbound_messages i where i.unit_id=m.unit_id and i.member_id=m.id order by i.received_at desc,i.id desc limit 1) inbound_message
 from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
 join app_sdr_lists l on l.id=p.list_id and l.unit_id=p.unit_id
 join app_sdr_list_contacts x on x.id=m.contact_id and x.unit_id=m.unit_id
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id
 join app_courses co on co.id=l.course_id and co.unit_id=l.unit_id
 left join lateral(select case when d.member_revision<>m.updated_at then 'stale' when d.status='pending' and d.created_at<now()-interval '2 minutes' then 'failed' else d.status end status,
 case when d.member_revision=m.updated_at and d.status='complete' then d.decision else null end decision,
 d.context_message,d.source_refs,d.created_at from app_sdr_response_drafts d where d.unit_id=j.unit_id and d.job_id=j.id order by d.created_at desc,d.id limit 1)d on true
 left join app_sdr_dispatches ledger on ledger.job_id=j.id and ledger.unit_id=j.unit_id
 left join app_sdr_worker_retries w on w.job_id=j.id and w.unit_id=j.unit_id
 where j.unit_id=$1 and j.state='review' and p.status='planning' and m.state not in ('closed','qualified')
 and a.status='active' and co.status='active' and a.course_id=l.course_id and a.class_date >= (now() at time zone 'America/Sao_Paulo')::date
 and not exists(select 1 from app_sdr_suppressions s where s.unit_id=m.unit_id and s.phone=m.phone)
 order by coalesce(w.needs_review,false) desc,j.due_at,j.id limit 20 offset $2`,[unit,(page-1)*20]),
 queryDb(`select count(*)::int n from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id join app_sdr_lists l on l.id=p.list_id and l.unit_id=p.unit_id
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id join app_courses co on co.id=l.course_id and co.unit_id=l.unit_id
 where j.unit_id=$1 and j.state='review' and p.status='planning' and m.state not in ('closed','qualified')
 and a.status='active' and co.status='active' and a.course_id=l.course_id and a.class_date >= (now() at time zone 'America/Sao_Paulo')::date
 and not exists(select 1 from app_sdr_suppressions s where s.unit_id=m.unit_id and s.phone=m.phone)`,[unit]),
 queryDb("select key,value from app_system_settings where key in ('system_locked',$1)",["system_locked_unit:"+unit])]);
 return {items:items.rows,total:total.rows[0].n,page,modelConfigured:!!process.env.OPENAI_API_KEY?.trim(),dispatchEnabled:false,systemLocked:lock.rows.find(x=>x.key==="system_locked")?.value!=="false"||lock.rows.some(x=>x.key!=="system_locked"&&x.value!=="false")};
}
export async function getJob(c:PoolClient,unit:string,jobId:string){
 const r=await c.query(`select j.id job_id,j.kind,j.state job_state,m.id member_id,m.state member_state,m.phone,m.summary,m.updated_at member_revision,
 m.campaign_id,m.human_paused,m.contact_id,p.autonomous,x.full_name,x.source_row,v.name agent_name,v.instructions,v.max_followups,l.course_id,l.attendance_id,
 co.name course_name,co.value::text price,a.city,a.state class_state,a.class_date::text
 from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
 join app_sdr_lists l on l.id=p.list_id and l.unit_id=p.unit_id
 join app_sdr_list_contacts x on x.id=m.contact_id and x.unit_id=m.unit_id
 join app_sdr_agent_versions v on v.id=p.agent_version_id and v.unit_id=p.unit_id
 join app_courses co on co.id=l.course_id and co.unit_id=l.unit_id
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id
 where j.id=$1 and j.unit_id=$2 for update of j,m`,[jobId,unit]);
 const j=r.rows[0];if(!j)throw new SdrError("Tarefa não encontrada.",404);
 const p=await campaign(c,unit,j.campaign_id);
 if(j.job_state!=="review"||p.status!=="planning"||!p.class_available||p.list_status!=="draft"||["closed","qualified"].includes(j.member_state))throw new SdrError("Tarefa não está disponível para revisão.",409);
 if(await liveEligibility(c,unit,j.phone))throw new SdrError("Contato não elegível; revise a campanha.",409);
 return j;
}
export async function generateSdrDraft(input:{unit:string;actor:string|null;jobId:string;requestId:string;message:string}){
 await ensureSdrAttendance();
 const reserved=await withTransaction(async c=>{
 await unitLock(c,input.unit);await requireUnlocked(c,input.unit);
 const j=await getJob(c,input.unit,input.jobId);
 if(input.actor===null&&(!j.autonomous||j.human_paused))throw new SdrError("IA pausada.",409);
 if(input.actor===null&&(await c.query("select 1 from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 and media_status in ('pending','failed') limit 1",[input.unit,j.member_id])).rowCount)throw new SdrError("Arquivo aguardando interpretação ou revisão humana.",409);
 const inbound=input.actor===null&&j.kind==="inbound"?await c.query("select body from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 order by received_at desc,id desc limit 1",[input.unit,j.member_id]):null;
 const message=redactOperationalText(inbound?.rows[0]?.body??input.message,j.full_name);
 const prior=await c.query("select d.id,d.job_id,d.context_message,d.status,d.decision,(d.member_revision=m.updated_at) current_revision from app_sdr_response_drafts d join app_sdr_members m on m.id=d.member_id and m.unit_id=d.unit_id where d.unit_id=$1 and d.request_id=$2",[input.unit,input.requestId]);
 if(prior.rowCount){const d=prior.rows[0];if(d.job_id!==j.job_id||d.context_message!==message)throw new SdrError("Solicitação já utilizada.",409);
 if(d.status==="complete"&&d.current_revision===true)return {replay:d.decision};
 throw new SdrError("Solicitação anterior indisponível; inicie outra revisão.",409)}
 await c.query("update app_sdr_response_drafts set status='failed',completed_at=now() where unit_id=$1 and job_id=$2 and status='pending' and created_at<now()-interval '2 minutes'",[input.unit,input.jobId]);
 if((await c.query("select 1 from app_sdr_response_drafts where unit_id=$1 and job_id=$2 and status='pending'",[input.unit,input.jobId])).rowCount)throw new SdrError("Já existe uma revisão em processamento.",409);
 const recent=await c.query("select count(*)::int n from app_sdr_response_drafts where unit_id=$1 and job_id=$2 and created_at>now()-interval '1 hour'",[input.unit,input.jobId]);
 if(recent.rows[0].n>=8)throw new SdrError("Limite de revisões por tarefa atingido nesta hora.",429);
 const notes=await c.query(`select speaker,body,outcome from (
  select 'lead' speaker,body,null::text outcome,received_at at,id::text id from app_sdr_inbound_messages where unit_id=$1 and member_id=$2
  union all select 'assistant',body,null,completed_at,job_id::text from app_sdr_dispatches where unit_id=$1 and member_id=$2 and (state='sent' or (state='resolved' and reason='verified_sent'))
  union all select 'human',body,null,coalesce(completed_at,created_at),id::text from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('sent','verified_sent')
  union all select 'note',body,outcome,created_at,id::text from app_sdr_memory_events where unit_id=$1 and member_id=$2 and actor_id is not null and kind='note' and body not like 'Envio da IA conferido pelo operador%'
 ) history order by at desc nulls last,id limit 16`,[input.unit,j.member_id]);
 const outbound=await c.query(`select exists(select 1 from app_sdr_dispatches where unit_id=$1 and member_id=$2 and (state='sent' or (state='resolved' and reason='verified_sent'))) or exists(select 1 from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('sent','verified_sent')) present`,[input.unit,j.member_id]);
 const sources=await c.query<Source>(`select id,title,left(content,2500) content,category,version from app_sdr_knowledge
 where unit_id=$1 and status='published' and (course_id is null or course_id=$2) and (attendance_id is null or attendance_id=$3)
 order by case when category='rules' then 0 when attendance_id is not null then 1 when course_id is not null then 2 else 3 end,
 ts_rank_cd(to_tsvector('portuguese',title||' '||content),plainto_tsquery('portuguese',$4)) desc,created_at desc,id limit 8`,[input.unit,j.course_id,j.attendance_id,message||j.summary||j.course_name]);
 const followups=await c.query("select count(*)::int n from app_sdr_jobs where unit_id=$1 and member_id=$2 and kind='followup'",[input.unit,j.member_id]);
 const refs=sources.rows.map(s=>({id:s.id,title:s.title,version:s.version}));
 await c.query("insert into app_sdr_response_drafts(unit_id,job_id,member_id,request_id,actor_id,context_message,member_revision,status,source_refs,context_snapshot) select $1,$2,m.id,$3,$4,$5,m.updated_at,'pending',$6::jsonb,$8::jsonb from app_sdr_members m where m.id=$7 and m.unit_id=$1",[input.unit,input.jobId,input.requestId,input.actor,message,JSON.stringify(refs),j.member_id,JSON.stringify({course:j.course_name,price:j.price,city:j.city,state:j.class_state,date:j.class_date})]);
 return {j,message,sources:sources.rows,history:notes.rows.reverse().map(n=>({speaker:n.speaker,body:redactOperationalText(n.body,j.full_name),outcome:n.outcome})),hasOutbound:outbound.rows[0].present,followups:followups.rows[0].n};
 });
 if("replay" in reserved)return {decision:reserved.replay,replayed:true,dispatchEnabled:false};
 try{
 const {j,message,sources,history,followups,hasOutbound}=reserved;
 const decision=stopDecision(message)??await modelDecision({agent:j.agent_name,instructions:j.instructions,context:{course:j.course_name,price:j.price,city:j.city,state:j.class_state,date:j.class_date,task:j.kind,hasOutbound,openingVariant:j.source_row,maxFollowups:j.max_followups,scheduledFollowups:followups},summary:redactOperationalText(j.summary,j.full_name),history,message:message|| (j.kind==="activation"?"Preparar primeira abordagem; não houve mensagem recebida nesta solicitação.":j.kind==="inbound"?"Preparar resposta considerando a mensagem recebida e o histórico revisado.":"Preparar retorno considerando somente o histórico registrado."),sources,mode:"review"});
 const result=await withTransaction(async c=>{
 await unitLock(c,input.unit);await requireUnlocked(c,input.unit);
 const current=await getJob(c,input.unit,input.jobId);
 if(input.actor===null&&(!current.autonomous||current.human_paused))throw new SdrError("IA pausada.",409);
 if(current.course_name!==j.course_name||current.price!==j.price||current.city!==j.city||current.class_state!==j.class_state||current.class_date!==j.class_date)throw new SdrError("Dados da turma mudaram. Gere nova proposta.",409);
 if(sources.length){
 const k=await c.query("select count(*)::int n from app_sdr_knowledge where unit_id=$1 and id=any($2::uuid[]) and status='published'",[input.unit,sources.map(s=>s.id)]);
 if(k.rows[0].n!==sources.length)throw new SdrError("O conhecimento mudou. Gere nova proposta.",409);
 }
 const valid=await c.query("select 1 from app_sdr_response_drafts d join app_sdr_members m on m.id=d.member_id and m.unit_id=d.unit_id where d.unit_id=$1 and d.request_id=$2 and d.status='pending' and d.member_revision=m.updated_at",[input.unit,input.requestId]);
 if(!valid.rowCount)throw new SdrError("O atendimento mudou. Gere nova proposta.",409);
 const due=decision.nextFollowupHours===null?true:(await c.query("select ((now()+make_interval(hours=>$1::int)) at time zone 'America/Sao_Paulo')::date<=class_date valid from app_course_attendances where id=$2 and unit_id=$3",[decision.nextFollowupHours,j.attendance_id,input.unit])).rows[0]?.valid===true;
 const safe=constrainOperationalDecision(decision,followups<j.max_followups&&due);
 await c.query("update app_sdr_response_drafts set status='complete',decision=$3::jsonb,completed_at=now() where unit_id=$1 and request_id=$2 and status='pending'",[input.unit,input.requestId,JSON.stringify(safe)]);
 return safe;
 });
 return {decision:result,replayed:false,dispatchEnabled:false};
 }catch(e){await queryDb("update app_sdr_response_drafts set status='failed',completed_at=now() where unit_id=$1 and request_id=$2 and status='pending'",[input.unit,input.requestId]);throw e}
}
