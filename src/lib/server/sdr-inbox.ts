import {ensureSdrScheduler} from "@/lib/server/sdr-autonomous";
import {readSdrControl} from "@/lib/server/sdr-control";
import {queryDb} from "@/lib/server/db";
import {ensureSdrAttendance} from "@/lib/server/sdr-attendance";
import {SdrError} from "@/lib/server/sdr";
import {SDR_STATES} from "@/lib/sdr";

const base=`from app_sdr_members m
 join app_sdr_list_contacts x on x.id=m.contact_id and x.unit_id=m.unit_id
 join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id
 join app_sdr_lists l on l.id=p.list_id and l.unit_id=p.unit_id
 join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id
 join app_courses co on co.id=l.course_id and co.unit_id=l.unit_id
 left join app_sdr_suppressions s on s.unit_id=m.unit_id and s.phone=m.phone`;

export async function getSdrInbox(unit:string,page:number,stage:string,search:string){
 await ensureSdrAttendance();
 if(stage&&!SDR_STATES.includes(stage as (typeof SDR_STATES)[number]))throw new SdrError("Etapa inválida.");
 const args=[unit,stage||null,search.trim().slice(0,100)];
 const filter=`where m.unit_id=$1 and ($2::text is null or x.state=$2)
 and ($3='' or strpos(lower(x.full_name),lower($3))>0 or strpos(m.phone,$3)>0 or strpos(lower(co.name),lower($3))>0)`;
 const [items,total,counts,settings]=await Promise.all([
 queryDb(`select m.id,m.contact_id,m.campaign_id,m.phone,m.state member_state,x.state,x.full_name,x.reason,
 m.human_paused,p.autonomous,p.status campaign_status,l.name campaign_name,co.name course_name,a.class_date::text,
 m.updated_at,s.phone is not null suppressed,
 (select i.body from app_sdr_inbound_messages i where i.unit_id=m.unit_id and i.member_id=m.id order by i.received_at desc,i.id desc limit 1) last_inbound,
 (select t.body from (select d.body,d.completed_at at from app_sdr_dispatches d where d.unit_id=m.unit_id and d.member_id=m.id and d.state='sent'
 union all select d.handoff_ack_body,d.handoff_ack_completed_at from app_sdr_dispatches d where d.unit_id=m.unit_id and d.member_id=m.id and d.handoff_ack_state='sent'
 union all select h.body,h.completed_at at from app_sdr_manual_messages h where h.unit_id=m.unit_id and h.member_id=m.id and h.state in ('sent','verified_sent')) t order by t.at desc limit 1) last_outbound
 ${base} ${filter} order by m.updated_at desc,m.id limit 30 offset $4`,[...args,(page-1)*30]),
 queryDb(`select count(*)::int total ${base} ${filter}`,args),
 queryDb(`select x.state,count(*)::int count ${base} where m.unit_id=$1 group by x.state`,[unit]),
 queryDb("select key,value from app_system_settings where key in ('system_locked',$1)",["system_locked_unit:"+unit])
 ]);
 return {items:items.rows,total:total.rows[0].total,counts:counts.rows,systemLocked:settings.rows.find(x=>x.key==="system_locked")?.value!=="false"||settings.rows.some(x=>x.key!=="system_locked"&&x.value!=="false")};
}

export async function getSdrThread(unit:string,member:string,before:string|null){
 await ensureSdrAttendance();
 const detail=await queryDb(`select m.id,m.contact_id,m.campaign_id,m.phone,m.state member_state,x.state,x.full_name,x.reason,x.crm_lead_id,
 m.human_paused,p.autonomous,p.status campaign_status,l.name campaign_name,co.name course_name,co.value::text price,a.class_date::text,a.city,a.state region,
 m.summary,m.updated_at,s.phone is not null suppressed,
 (select count(*)::int from app_sdr_inbound_messages i where i.unit_id=m.unit_id and i.member_id=m.id and i.media_status in ('pending','failed')) media_pending,
 (select min(j.due_at) from app_sdr_jobs j where j.unit_id=m.unit_id and j.member_id=m.id and j.state in ('queued','review')) next_task,
 exists(select 1 from app_sdr_dispatches d where d.unit_id=m.unit_id and d.member_id=m.id and d.state in ('uncertain','reserved')) dispatch_attention,
 (select jsonb_build_object('jobId',d.job_id,'state',d.state,'body',d.body) from app_sdr_dispatches d where d.unit_id=m.unit_id and d.member_id=m.id and d.state in ('reserved','uncertain') order by d.created_at desc limit 1) auto_attention,
 (select d.handoff_ack_state from app_sdr_dispatches d where d.unit_id=m.unit_id and d.member_id=m.id and d.state='handoff' order by d.created_at desc limit 1) handoff_ack_state,
 (select jsonb_build_object('id',h.id,'state',h.state,'body',h.body) from app_sdr_manual_messages h where h.unit_id=m.unit_id and h.member_id=m.id and h.state in ('reserved','uncertain') limit 1) manual_attention
 ${base} where m.unit_id=$1 and m.id=$2`,[unit,member]);
 if(!detail.rowCount)throw new SdrError("Conversa não encontrada.",404);
 // Only actual provider-confirmed outbound messages are bubbles. Notes and handoff remain separate events.
 const rows=await queryDb(`select * from (
 select i.id::text id,'inbound' kind,case when i.media_type is null then i.body else
 '['||case i.media_type when 'audio' then 'Áudio' when 'image' then 'Imagem' when 'document' then 'Documento' when 'video' then 'Vídeo' else 'Arquivo' end||' · '||
 case i.media_status when 'ready' then 'interpretação automática' when 'failed' then 'revisão humana necessária' when 'reviewed' then 'atendido por humano' else 'aguardando interpretação' end||']'||E'\\n'||i.body end body,i.received_at at from app_sdr_inbound_messages i where i.unit_id=$1 and i.member_id=$2
 union all select d.job_id::text id,'outbound' kind,d.body,d.completed_at at from app_sdr_dispatches d where d.unit_id=$1 and d.member_id=$2 and d.state='sent'
 union all select d.job_id::text id,'auto_verified' kind,d.body,d.completed_at at from app_sdr_dispatches d where d.unit_id=$1 and d.member_id=$2 and d.state='resolved' and d.reason='verified_sent'
 union all select d.job_id::text id,'outbound' kind,d.handoff_ack_body,d.handoff_ack_completed_at at from app_sdr_dispatches d where d.unit_id=$1 and d.member_id=$2 and d.handoff_ack_state='sent'
 union all select d.job_id::text||'-ack' id,'event' kind,case when d.handoff_ack_state='uncertain' then 'Confirmação de encaminhamento incerta: confira o WhatsApp; não haverá reenvio automático.' else 'Confirmação de encaminhamento não enviada; a transferência ao CRM foi preservada.' end body,coalesce(d.handoff_ack_completed_at,d.completed_at) at from app_sdr_dispatches d where d.unit_id=$1 and d.member_id=$2 and d.handoff_ack_state in ('uncertain','not_sent')
 union all select d.job_id::text id,'event' kind,case when d.state='handoff' then case when d.reason like 'crm:%' then 'Encaminhamento ao atendimento comercial' else 'Qualificado; transferência ao CRM requer revisão humana' end when d.state='closed' then 'Atendimento encerrado pela IA' else 'Envio com confirmação pendente; verificar WhatsApp' end body,coalesce(d.completed_at,d.created_at) at from app_sdr_dispatches d where d.unit_id=$1 and d.member_id=$2 and d.state in ('handoff','closed','uncertain','reserved')
 union all select h.id::text id,'human' kind,h.body,h.completed_at at from app_sdr_manual_messages h where h.unit_id=$1 and h.member_id=$2 and h.state='sent'
 union all select h.id::text id,'human_verified' kind,h.body,h.completed_at at from app_sdr_manual_messages h where h.unit_id=$1 and h.member_id=$2 and h.state='verified_sent'
 union all select h.id::text id,'event' kind,case when h.state='failed' then 'Envio manual não realizado' when h.state='verified_not_sent' then 'Envio manual conferido: não enviado' else 'Envio manual aguardando confirmação' end body,coalesce(h.completed_at,h.created_at) at from app_sdr_manual_messages h where h.unit_id=$1 and h.member_id=$2 and h.state in ('reserved','uncertain','failed','verified_not_sent')
 union all select e.id::text id,'note' kind,e.body,e.created_at at from app_sdr_memory_events e where e.unit_id=$1 and e.member_id=$2 and e.actor_id is not null and not exists(select 1 from app_sdr_manual_messages h where h.unit_id=e.unit_id and h.member_id=e.member_id and h.id=e.request_id)
 ) t where ($3::timestamptz is null or at<$3::timestamptz) order by at desc,kind,id limit 101`,[unit,member,before]);
 return {contact:detail.rows[0],messages:rows.rows.slice(0,100).reverse(),more:rows.rows.length>100};
}

export async function getSdrMetrics(unit:string){
 await ensureSdrScheduler();
 const r=await queryDb(`with contacts as (
 select x.*,exists(select 1 from app_sdr_members m join app_sdr_dispatches d on d.unit_id=m.unit_id and d.member_id=m.id where m.unit_id=x.unit_id and m.contact_id=x.id and d.state='sent') sent,
 exists(select 1 from app_sdr_members m join app_sdr_inbound_messages i on i.unit_id=m.unit_id and i.member_id=m.id where m.unit_id=x.unit_id and m.contact_id=x.id) replied,
 exists(select 1 from app_sdr_members m join app_sdr_dispatches d on d.unit_id=m.unit_id and d.member_id=m.id where m.unit_id=x.unit_id and m.contact_id=x.id and d.state='handoff') qualified,
 exists(select 1 from app_sdr_members m join app_sdr_dispatches d on d.unit_id=m.unit_id and d.member_id=m.id where m.unit_id=x.unit_id and m.contact_id=x.id and d.state='handoff' and d.reason like 'crm:%') transferred
 from app_sdr_list_contacts x where x.unit_id=$1
 ) select count(distinct contacts.phone)::int imported,count(distinct contacts.phone) filter(where sent)::int contacted,
 count(distinct contacts.phone) filter(where replied)::int replied,count(distinct contacts.phone) filter(where qualified or state in ('qualified','transferred'))::int qualified,
 count(distinct contacts.phone) filter(where transferred or state='transferred')::int transferred,
 count(distinct contacts.phone) filter(where (transferred or contacts.state='transferred') and lead.stage='Matriculado')::int enrolled
 from contacts left join app_leads lead on lead.id=contacts.crm_lead_id and lead.unit_id=contacts.unit_id`,[unit]);
 const status=await queryDb(`select
 (select count(*)::int from app_sdr_campaigns where unit_id=$1 and status='planning' and autonomous) active_campaigns,
 (select count(*)::int from app_sdr_jobs where unit_id=$1 and state in ('queued','review')) pending_jobs,
 (select count(*)::int from app_sdr_dispatches where unit_id=$1 and (state='uncertain' or handoff_ack_state='uncertain'))+(select count(*)::int from app_sdr_manual_messages where unit_id=$1 and state='uncertain') uncertain,
 (select count(*)::int from app_sdr_agent_versions where unit_id=$1 and status='published') agents,
 (select count(*)::int from app_sdr_knowledge where unit_id=$1 and status='published') knowledge,
 exists(select 1 from app_sdr_whatsapp_connections where unit_id=$1 and enabled and webhook_configured_at is not null) webhook_configured,
 (select count(*)::int from app_sdr_dispatches where unit_id=$1 and ((state in ('reserved','sent','uncertain','resolved') and created_at>now()-interval '1 hour') or handoff_ack_attempt_at>now()-interval '1 hour')) hourly_attempts,
 (select count(*)::int from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id join app_sdr_campaigns p on p.id=m.campaign_id and p.unit_id=m.unit_id where j.unit_id=$1 and j.kind='inbound' and j.state in ('queued','review') and p.status='planning' and p.autonomous and not m.human_paused) inbound_pending,
 (select count(*)::int from app_sdr_worker_retries r join app_sdr_jobs j on j.id=r.job_id and j.unit_id=r.unit_id where r.unit_id=$1 and r.needs_review and j.state='review' and not exists(select 1 from app_sdr_dispatches d where d.job_id=j.id)) needs_review,
 (select count(*)::int from app_sdr_worker_retries r join app_sdr_jobs j on j.id=r.job_id and j.unit_id=r.unit_id where r.unit_id=$1 and not r.needs_review and r.next_attempt_at>now() and j.state='review' and not exists(select 1 from app_sdr_dispatches d where d.job_id=j.id)) retry_pending,
 (select last_finished_at from app_sdr_worker_state where unit_id=$1) worker_last_run,
 (select channel_state from app_sdr_worker_state where unit_id=$1) worker_channel,
 (select failed from app_sdr_worker_state where unit_id=$1) worker_failed`,[unit]);
 const {settings:policy}=await readSdrControl(unit);
 return {...r.rows[0],...status.rows[0],hourly_limit:policy.hourlyAttempts,cycle_limit:policy.perUnitCycle};
}
