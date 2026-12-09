import {resolveFinancialLanguage} from "@/lib/star-language";
import {classifyDailyRecord,normalizedName,saoPauloDay} from "@/lib/star-daily-portfolio";
import {ensureQualification} from "@/lib/server/star-financial-qualification";
import {qualificationStatus,type Stage} from "@/lib/star-financial-qualification";
import { ensureQueue } from "@/lib/server/star-communication";
import { ensureRuntimeSchema, queryDb } from "@/lib/server/db";
import { communicationReview, type QueueCandidate } from "@/lib/star-communication";
import { parseManualEntry } from "@/lib/star-financial-workspace";

let initialized: Promise<void> | undefined;
export function ensureWorkspace() {
 return initialized ??= ensureQueue().then(()=>ensureQualification()).then(()=>ensureRuntimeSchema("star-financial-workspace-v2", `
  create table if not exists app_star_financial_entries (
   id uuid primary key default gen_random_uuid(),
   unit_id uuid not null references app_units(id) on delete restrict,
   title_id uuid not null references app_star_collection_titles(id) on delete restrict,
   request_id uuid not null,
   kind text not null check(kind in ('inbound','outbound','note')),
   channel text not null check(channel in ('internal','phone','email','other','in_person')),
   content text not null check(char_length(content) between 1 and 3000),
   created_by uuid not null references app_users(id),
   created_at timestamptz not null default now(),
   unique(unit_id,request_id),
   check((kind='note')=(channel='internal'))
  );
  create index if not exists app_star_financial_entries_title_idx
    on app_star_financial_entries(unit_id,title_id,created_at desc);
  create table if not exists app_star_imported_messages(
   id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),
   title_id uuid not null references app_star_collection_titles(id),
   session_name text not null,provider_id text not null,phone_digits text not null,
   direction text not null check(direction in ('inbound','outbound')),
   content text not null check(char_length(content) between 1 and 3000),
   intent text check(intent in ('opt_out','wrong_number','dispute','paid_claim','installments','full_payment','other')),
   message_at timestamptz not null,imported_at timestamptz not null default now(),
   imported_by uuid not null references app_users(id),unique(session_name,provider_id)
  );
  create index if not exists app_star_imported_messages_title_idx on app_star_imported_messages(unit_id,title_id,message_at desc);
 `)).catch(e=>{initialized=undefined;throw e;});
}
const titleFields = `t.id,t.student_name,t.responsible_name,t.phone,t.course_name,t.class_name,
 t.status,t.source_status,t.source,t.currency_code,t.open_amount::float8,t.due_date::text,
 t.updated_at::text,t.first_seen_at::text,t.contract_reference,t.installment_reference`;
export async function listFinancialWorkspace(unitId:string) {
 await ensureWorkspace();
 const result=await queryDb<QueueCandidate & {id:string;qualification_stage:Stage|null;qualification_at:string|null;last_inbound:string|null;last_outbound:string|null;outbound_count:number;student_name:string;first_seen_at:string;has_prior_contact:boolean;has_promise:boolean;imported_opt_out:boolean;imported_intent:string|null;argentine_flag:string|null;preferred_language:string|null}>(`select ${titleFields},
   count(*) over(partition by regexp_replace(coalesce(t.phone,''),'[^0-9]','','g'))::int as phone_count,
   t.source_row->>'argentino' as argentine_flag,p.language as preferred_language,d.phone_digits as draft_phone,
   coalesce(a.has_contact,false) as has_prior_contact,coalesce(a.has_promise,false) as has_promise,
   q.stage as qualification_stage,q.created_at::text as qualification_at,greatest(e.last_inbound,m.last_inbound)::text as last_inbound,greatest(e.last_outbound,m.last_outbound)::text as last_outbound,(e.outbound_count+m.outbound_count)::int as outbound_count,
   coalesce(m.opt_out,false) as imported_opt_out,case when i.message_at>coalesce(q.created_at,'1970-01-01'::timestamptz) then i.intent else null end as imported_intent,
   greatest(a.latest,e.latest,d.created_at,q.created_at,m.latest)::text as last_activity,
   (d.id is not null) as has_draft,
   (a.latest is not null or e.latest is not null or m.latest is not null) as has_history
 from app_star_collection_titles t
 left join lateral(select max(created_at) as latest,bool_or(action_type='contact') as has_contact,bool_or(action_type='promise') as has_promise from app_star_collection_actions where unit_id=t.unit_id and title_id=t.id) a on true
 left join lateral(select max(created_at) as latest,max(created_at) filter(where kind='inbound') as last_inbound,max(created_at) filter(where kind='outbound') as last_outbound,count(*) filter(where kind='outbound')::int as outbound_count from app_star_financial_entries where unit_id=t.unit_id and title_id=t.id) e on true
 left join lateral(select max(message_at) as latest,max(message_at) filter(where direction='inbound') as last_inbound,max(message_at) filter(where direction='outbound') as last_outbound,count(*) filter(where direction='outbound')::int as outbound_count,bool_or(intent='opt_out') as opt_out from app_star_imported_messages where unit_id=t.unit_id and title_id=t.id) m on true
 left join lateral(select intent,message_at from app_star_imported_messages where unit_id=t.unit_id and title_id=t.id and direction='inbound' and intent<>'other' order by message_at desc,id desc limit 1) i on true
 left join lateral(select stage,created_at from app_star_qualification_events where unit_id=t.unit_id and title_id=t.id order by created_at desc,id desc limit 1) q on true
 left join app_star_language_preferences p on p.unit_id=t.unit_id and p.title_id=t.id and p.phone_digits=regexp_replace(coalesce(t.phone,''),'[^0-9]','','g')
 left join app_star_communication_drafts d on d.unit_id=t.unit_id and d.title_id=t.id
 where t.unit_id=$1
 order by greatest(a.latest,e.latest,d.created_at,q.created_at,m.latest) desc nulls last,t.student_name,t.id limit 10001`,[unitId]);
 if(result.rows.length>10000)throw Error("Carteira acima do limite da central.");
 const names=new Map<string,number>();
 for(const row of result.rows){const name=normalizedName(row.student_name);if(name)names.set(name,(names.get(name)??0)+1);}
 const day=saoPauloDay();
 return {rows:result.rows.map(row=>{
  const review_reasons=communicationReview(row);
  const overlap=(names.get(normalizedName(row.student_name))??0)>1;
  if(overlap)review_reasons.push("Possível histórico em outro registro do mesmo nome; conferir identidade.");
  if(row.has_prior_contact&&!row.outbound_count)review_reasons.push("Há tentativa anterior sem confirmação de envio; conferir histórico.");
  if(row.imported_opt_out)review_reasons.push("Solicitação de interrupção registrada no WhatsApp.");
  if(["wrong_number","dispute","paid_claim"].includes(row.imported_intent??""))review_reasons.push("Resposta financeira exige avaliação humana.");
  const qualification=qualificationStatus({stage:row.qualification_stage,stageAt:row.qualification_at,lastInbound:row.last_inbound,lastOutbound:row.last_outbound,outboundCount:row.outbound_count,financialStatus:row.status,reviewReasons:review_reasons});
  if(["new","waiting","responded","interested","no_return"].includes(qualification.stage)){
   if(row.imported_opt_out)qualification.stage="suspended";
   else if(row.imported_intent==="wrong_number")qualification.stage="wrong_number";
   else if(row.imported_intent==="dispute")qualification.stage="disputed";
   else if(row.imported_intent==="paid_claim")qualification.stage="payment_review";
   else if(["installments","full_payment"].includes(row.imported_intent??"")&&review_reasons.length===0)qualification.stage="interested";
   if(!["new","waiting"].includes(qualification.stage)){qualification.contactPaused=true;qualification.reviewDue=false;qualification.nextReview=null;}
  }
  const dailyCategory=classifyDailyRecord({stage:qualification.stage,attempts:qualification.attempts,hasPriorContact:row.has_prior_contact,hasInbound:!!row.last_inbound,hasPromise:row.has_promise,reviewReasons:review_reasons,possibleIdentityOverlap:overlap,financialStatus:row.status});
  const resolved=resolveFinancialLanguage(row.argentine_flag,row.preferred_language);
  return {...row,language:resolved.language,sourceLanguage:resolved.source,review_reasons,qualification,dailyCategory,newlyImported:saoPauloDay(new Date(row.first_seen_at))===day};
 }),liveMessaging:false};
}
export async function financialWorkspaceDetail(unitId:string,titleId:string) {
 await ensureWorkspace();
 const title=await queryDb(`select ${titleFields} from app_star_collection_titles t where t.unit_id=$1 and t.id=$2`,[unitId,titleId]);
 if(!title.rowCount)return null;
 const timeline=await queryDb(`
 select * from (
  select e.id::text,e.kind,e.channel,e.content,e.created_at::text,u.name as author,
    null::float8 as promised_amount,null::text as promised_date,null::text as currency_code
  from app_star_financial_entries e join app_users u on u.id=e.created_by
  where e.unit_id=$1 and e.title_id=$2
  union all
  select a.id::text,a.action_type,'internal',a.description,a.created_at::text,u.name,
    a.promised_amount::float8,a.promised_date::text,a.currency_code
  from app_star_collection_actions a join app_users u on u.id=a.created_by
  where a.unit_id=$1 and a.title_id=$2
  union all
  select d.id::text,'draft','internal',d.message,d.created_at::text,u.name,
    null::float8,null::text,null::text
  from app_star_communication_drafts d join app_users u on u.id=d.created_by
  where d.unit_id=$1 and d.title_id=$2
  union all
  select m.id::text,m.direction,'whatsapp',m.content,m.message_at::text,'WhatsApp · histórico importado',
    null::float8,null::text,null::text
  from app_star_imported_messages m
  where m.unit_id=$1 and m.title_id=$2
  union all
  select q.id::text,'qualification','internal',q.stage || ': ' || q.reason,q.created_at::text,u.name,
    null::float8,null::text,null::text
  from app_star_qualification_events q join app_users u on u.id=q.created_by
  where q.unit_id=$1 and q.title_id=$2
 ) timeline order by created_at desc,id desc limit 201`,[unitId,titleId]);
 return {title:title.rows[0],timeline:timeline.rows.slice(0,200).reverse(),hasOlder:timeline.rows.length>200,liveMessaging:false};
}
export async function recordManualFinancialEntry(unitId:string,userId:string,titleId:string,requestId:string,entry:NonNullable<ReturnType<typeof parseManualEntry>>) {
 await ensureWorkspace();
 const result=await queryDb(`insert into app_star_financial_entries(unit_id,title_id,request_id,kind,channel,content,created_by)
 select t.unit_id,t.id,$3,$4,$5,$6,$7 from app_star_collection_titles t where t.unit_id=$1 and t.id=$2
 on conflict(unit_id,request_id) do nothing returning id`,[unitId,titleId,requestId,entry.kind,entry.channel,entry.content,userId]);
 if(result.rowCount)return {ok:true,duplicate:false};
 const existing=await queryDb(`select id from app_star_financial_entries where unit_id=$1 and title_id=$2 and request_id=$3
 and kind=$4 and channel=$5 and content=$6 and created_by=$7`,[unitId,titleId,requestId,entry.kind,entry.channel,entry.content,userId]);
 return existing.rowCount?{ok:true,duplicate:true}:{ok:false,duplicate:false};
}
