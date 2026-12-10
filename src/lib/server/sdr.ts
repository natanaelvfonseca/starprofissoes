import { createHash } from "node:crypto";
import { ensureRuntimeSchema,queryDb,withTransaction } from "@/lib/server/db";
import { ensureCommercialSchema } from "@/lib/server/commercial-schema";
import { ensureCourseAttendanceSchema } from "@/lib/server/course-attendances";
import { canonicalSdrPhone,classifySdrMatch,prepareSdrRows,type SdrGoal,type SdrImportRow,type SdrCrmMatch } from "@/lib/sdr";

export class SdrError extends Error {constructor(message:string,public status=400){super(message)}}
let schema:Promise<void>|null=null;
export function ensureSdrSchema(){
 return schema??=(async()=>{
  await ensureCommercialSchema();await ensureCourseAttendanceSchema();
  await ensureRuntimeSchema("sdr-foundation",`
  create table if not exists app_sdr_lists(
   id uuid primary key default gen_random_uuid(), unit_id uuid not null references app_units(id),
   attendance_id uuid not null references app_course_attendances(id), course_id uuid not null references app_courses(id),
   name text not null, source text not null, goal text not null check(goal in ('activation','reactivation','followup')),
   request_id uuid not null, payload_hash text not null, created_by uuid references app_users(id) on delete set null,
   input_count integer not null, invalid_count integer not null, duplicate_count integer not null,
   status text not null default 'draft' check(status in ('draft','paused','archived')),
   created_at timestamptz not null default now(), unique(unit_id,request_id),unique(unit_id,id)
  );
  create table if not exists app_sdr_list_contacts(
   id uuid primary key default gen_random_uuid(), unit_id uuid not null, list_id uuid not null,
   crm_lead_id uuid references app_leads(id) on delete set null, full_name text not null, phone text not null,
   observations text not null default '', source_row integer not null,
   state text not null default 'review' check(state in ('review','excluded','ready','contacted','conversation','followup','qualified','transferred','closed')),
   reason text not null, created_at timestamptz not null default now(),
   foreign key(unit_id,list_id) references app_sdr_lists(unit_id,id) on delete cascade,
   unique(list_id,phone)
  );
  create index if not exists app_sdr_lists_unit_created on app_sdr_lists(unit_id,created_at desc);
  create index if not exists app_sdr_contacts_unit_phone on app_sdr_list_contacts(unit_id,phone);
  create index if not exists app_sdr_contacts_list_state on app_sdr_list_contacts(unit_id,list_id,state,id);
  create table if not exists app_sdr_knowledge(
   id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),
   course_id uuid references app_courses(id),attendance_id uuid references app_course_attendances(id),
   title text not null, content text not null, category text not null check(category in ('institution','course','class','sales','rules')),
   status text not null default 'draft' check(status in ('draft','published','archived')),
   version integer not null default 1,created_by uuid references app_users(id) on delete set null,
   created_at timestamptz not null default now()
  );
  create index if not exists app_sdr_knowledge_unit on app_sdr_knowledge(unit_id,created_at desc);
  `);
 })().catch(e=>{schema=null;throw e});
}
export async function sdrOverview(unit:string){
 await ensureSdrSchema();
 const [classes,lists,counts,knowledge]=await Promise.all([
 queryDb(`select a.id,a.course_id,c.name course_name,a.city,a.state,a.class_date::text,c.value::float course_value,
  (a.class_date >= (now() at time zone 'America/Sao_Paulo')::date) available
  from app_course_attendances a join app_courses c on c.id=a.course_id and c.unit_id=a.unit_id
  where a.unit_id=$1 and a.status='active' and c.status='active' order by a.class_date,c.name,a.city`,[unit]),
 queryDb(`select l.id,l.name,l.source,l.goal,l.status,l.created_at,l.input_count,l.invalid_count,l.duplicate_count,
  c.name course_name,a.city,a.state,a.class_date::text,
  count(x.id)::int contacts,count(x.id) filter(where x.state='review')::int review,
  count(x.id) filter(where x.state='excluded')::int excluded
  from app_sdr_lists l join app_courses c on c.id=l.course_id and c.unit_id=l.unit_id
  join app_course_attendances a on a.id=l.attendance_id and a.unit_id=l.unit_id
  left join app_sdr_list_contacts x on x.list_id=l.id and x.unit_id=l.unit_id
  where l.unit_id=$1 group by l.id,c.name,a.city,a.state,a.class_date order by l.created_at desc,l.id limit 100`,[unit]),
 queryDb(`select state,count(*)::int count from app_sdr_list_contacts where unit_id=$1 group by state`,[unit]),
 queryDb(`select count(*)::int count from app_sdr_knowledge where unit_id=$1 and status<>'archived'`,[unit])]);
 return {classes:classes.rows,lists:lists.rows,counts:counts.rows,knowledgeCount:knowledge.rows[0].count,dispatchEnabled:false};
}
export async function sdrListContacts(unit:string,listId:string,page:number,state:string|null){
 await ensureSdrSchema();
 const list=await queryDb("select id,name from app_sdr_lists where unit_id=$1 and id=$2",[unit,listId]);
 if(!list.rowCount)throw new SdrError("Lista não encontrada.",404);
 const args=[unit,listId,state];
 const [rows,total]=await Promise.all([
 queryDb(`select id,full_name,phone,observations,source_row,state,reason,crm_lead_id from app_sdr_list_contacts
 where unit_id=$1 and list_id=$2 and ($3::text is null or state=$3) order by source_row,id limit 50 offset $4`,[...args,(page-1)*50]),
 queryDb(`select count(*)::int count from app_sdr_list_contacts where unit_id=$1 and list_id=$2 and ($3::text is null or state=$3)`,args)]);
 return {list:list.rows[0],contacts:rows.rows,total:total.rows[0].count,page};
}
export async function importSdrList(input:{unit:string;actor:string;requestId:string;name:string;source:string;goal:SdrGoal;attendanceId:string;rows:SdrImportRow[]}){
 await ensureSdrSchema();
 const prepared=prepareSdrRows(input.rows);
 if(!prepared.contacts.length)throw new SdrError("Nenhum contato válido para importar.");
 const hash=createHash("sha256").update(JSON.stringify([input.name,input.source,input.goal,input.attendanceId,input.rows])).digest("hex");
 return withTransaction(async client=>{
  await client.query("select pg_advisory_xact_lock(hashtext($1))",["sdr-import:"+input.unit]);
  const previous=await client.query("select id,payload_hash from app_sdr_lists where unit_id=$1 and request_id=$2",[input.unit,input.requestId]);
  if(previous.rowCount){
   if(previous.rows[0].payload_hash!==hash)throw new SdrError("Solicitação já utilizada com dados diferentes.",409);
   return {id:previous.rows[0].id,replayed:true};
  }
  const cls=await client.query(`select a.course_id from app_course_attendances a join app_courses c on c.id=a.course_id and c.unit_id=a.unit_id
    where a.id=$1 and a.unit_id=$2 and a.status='active' and c.status='active'
    and a.class_date >= (now() at time zone 'America/Sao_Paulo')::date for share of a,c`,[input.attendanceId,input.unit]);
  if(!cls.rowCount)throw new SdrError("Selecione uma turma ativa, atual ou futura, da unidade.");
  const leadRows=await client.query<{id:string;phone:string;phone2:string|null;stage:string;assigned:boolean}>(`select id,phone,phone2,stage,(created_by is not null and not shared_queue) assigned from app_leads where unit_id=$1`,[input.unit]);
  const matches=new Map<string,Map<string,SdrCrmMatch>>();
  for(const l of leadRows.rows)for(const p of [l.phone,l.phone2]){
   const phone=canonicalSdrPhone(p);if(!phone)continue;
   if(!matches.has(phone))matches.set(phone,new Map());
   matches.get(phone)!.set(l.id,{id:l.id,stage:l.stage,assigned:l.assigned});
  }
  const created=await client.query(`insert into app_sdr_lists(unit_id,attendance_id,course_id,name,source,goal,request_id,payload_hash,created_by,input_count,invalid_count,duplicate_count)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,[input.unit,input.attendanceId,cls.rows[0].course_id,input.name,input.source,input.goal,input.requestId,hash,input.actor,input.rows.length,prepared.invalid,prepared.duplicates]);
  const id=created.rows[0].id as string;
  const contacts=prepared.contacts.map(c=>({...c,...classifySdrMatch([... (matches.get(c.phone)?.values()??[])])}));
  // A single parameterized statement; CRM records remain untouched.
  await client.query(`insert into app_sdr_list_contacts(unit_id,list_id,crm_lead_id,full_name,phone,observations,source_row,state,reason)
   select $1,$2,nullif(x."leadId",'')::uuid,x."fullName",x.phone,x.observations,x."row",x.state,x.reason
   from jsonb_to_recordset($3::jsonb) as x("leadId" text,"fullName" text,phone text,observations text,"row" int,state text,reason text)`,[input.unit,id,JSON.stringify(contacts)]);
  return {id,replayed:false,contacts:contacts.length,invalid:prepared.invalid,duplicates:prepared.duplicates,review:contacts.filter(c=>c.state==="review").length,excluded:contacts.filter(c=>c.state==="excluded").length};
 });
}
export async function listSdrKnowledge(unit:string){
 await ensureSdrSchema();
 return (await queryDb(`select k.id,k.title,k.content,k.category,k.status,k.version,k.created_at,c.name course_name,a.city,a.class_date::text
 from app_sdr_knowledge k left join app_courses c on c.id=k.course_id and c.unit_id=k.unit_id
 left join app_course_attendances a on a.id=k.attendance_id and a.unit_id=k.unit_id
 where k.unit_id=$1 and k.status<>'archived' order by k.created_at desc limit 100`,[unit])).rows;
}
export async function saveSdrKnowledge(input:{unit:string;actor:string;title:string;content:string;category:string;courseId:string|null;attendanceId:string|null}){
 await ensureSdrSchema();
 return withTransaction(async client=>{
  let course=input.courseId;
  if(input.attendanceId){
   const r=await client.query("select course_id from app_course_attendances where unit_id=$1 and id=$2",[input.unit,input.attendanceId]);
   if(!r.rowCount||course&&course!==r.rows[0].course_id)throw new SdrError("Turma incompatível.");
   course=r.rows[0].course_id;
  }
  if(course&&!(await client.query("select id from app_courses where unit_id=$1 and id=$2",[input.unit,course])).rowCount)throw new SdrError("Curso inválido.");
  if(input.category==="class"&&!input.attendanceId||input.category==="course"&&!course)throw new SdrError("Selecione o vínculo do conhecimento.");
  const r=await client.query("insert into app_sdr_knowledge(unit_id,course_id,attendance_id,title,content,category,created_by) values($1,$2,$3,$4,$5,$6,$7) returning id",[input.unit,course,input.attendanceId,input.title,input.content,input.category,input.actor]);
  return {id:r.rows[0].id};
 });
}
