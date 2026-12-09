import {resolveFinancialLanguage} from "@/lib/star-language";
import { ensureStarCollectionsSchema } from "@/lib/server/star-collections";
import { ensureRuntimeSchema, queryDb, withTransaction } from "@/lib/server/db";
import { communicationReview, neutralFinancialMessage, phoneDigits, type QueueCandidate } from "@/lib/star-communication";

let schema: Promise<void> | undefined;
export function ensureQueue() {
  return schema ??= ensureStarCollectionsSchema().then(() => ensureRuntimeSchema("star-communication-drafts-v2", `
    create table if not exists app_star_communication_drafts (
      id uuid primary key default gen_random_uuid(),
      unit_id uuid not null references app_units(id) on delete restrict,
      title_id uuid not null references app_star_collection_titles(id) on delete restrict,
      phone_digits text not null,
      language text not null check(language in ('pt','es')),
      message text not null,
      created_by uuid not null references app_users(id),
      created_at timestamptz not null default now(),
      unique(unit_id,title_id), unique(unit_id,phone_digits)
    );
    create table if not exists app_star_language_preferences (
      unit_id uuid not null references app_units(id),title_id uuid not null references app_star_collection_titles(id),
      language text not null check(language in ('pt','es')),phone_digits text not null,
      updated_by uuid not null references app_users(id),updated_at timestamptz not null default now(),
      primary key(unit_id,title_id)
    );
  `)).catch(e => { schema = undefined; throw e; });
}
type Candidate = QueueCandidate & {
  id: string; student_name: string; responsible_name: string | null;
  argentine_flag:string|null; preferred_language:string|null; draft_language:string|null; draft_id: string | null; draft_message: string | null; draft_at: string | null;
};
const candidateSql = `
  with source as (
    select t.*, regexp_replace(coalesce(t.phone,''),'[^0-9]','','g') as digits
      from app_star_collection_titles t where t.unit_id=$1
  ), counted as (
    select source.*, count(*) over(partition by digits)::int as phone_count from source
  )
  select t.id,t.student_name,t.responsible_name,t.phone,t.status,t.source_status,t.currency_code,
    t.open_amount::float8,t.due_date::text,t.phone_count,
    t.source_row->>'argentino' as argentine_flag,p.language as preferred_language,d.language as draft_language,d.phone_digits as draft_phone,d.id as draft_id,d.message as draft_message,d.created_at::text as draft_at
    from counted t left join app_star_communication_drafts d on d.unit_id=$1 and d.title_id=t.id
    left join app_star_language_preferences p on p.unit_id=t.unit_id and p.title_id=t.id and p.phone_digits=t.digits
    where t.status in ('open','unverified') and t.source_status is distinct from 'not_returned'
`;
export async function listCommunicationQueue(unitId: string) {
  await ensureQueue();
  const result = await queryDb<Candidate>(candidateSql + " order by t.student_name,t.id limit 10001", [unitId]);
  if (result.rows.length > 10000) throw new Error("Carteira acima do limite de conferência.");
  return { rows: result.rows.map(row => ({ ...row, ...resolveFinancialLanguage(row.argentine_flag,row.preferred_language), reasons: communicationReview(row) })), sendingEnabled: false };
}
export async function prepareCommunicationDraft(unitId: string, userId: string, titleId: string, language: "pt" | "es") {
  await ensureQueue();
  return withTransaction(async client => {
    // Serializa criação de rascunhos por unidade. Nunca chama provedor externo.
    await client.query("select pg_advisory_xact_lock(hashtext($1))", ["star-draft:" + unitId]);
    const result = await client.query<Candidate>(candidateSql + " and t.id=$2", [unitId,titleId]);
    const row = result.rows[0];
    if (!row) return {ok:false as const, reason:"Registro não encontrado na carteira ativa."};
    const reasons = communicationReview(row);
    if (reasons.length) return {ok:false as const, reason:reasons.join("; ")};
    const resolved=resolveFinancialLanguage(row.argentine_flag,row.preferred_language);
    if(!resolved.language||resolved.language!==language)return {ok:false as const,reason:"Idioma não confirmado ou diferente da preferência registrada."};
    if(row.draft_id&&row.draft_language!==language)return {ok:false as const,reason:"Rascunho antigo em outro idioma; requer revisão."};
    if (row.draft_id) return {ok:true as const, existing:true};
    const inserted = await client.query(`insert into app_star_communication_drafts(unit_id,title_id,phone_digits,language,message,created_by)
      values($1,$2,$3,$4,$5,$6) on conflict do nothing returning id`,
      [unitId,titleId,phoneDigits(row.phone),language,neutralFinancialMessage(language),userId]);
    if (!inserted.rowCount) return {ok:false as const,reason:"Já existe rascunho para este telefone."};
    return {ok:true as const,existing:false};
  });
}

export async function saveFinancialLanguage(unitId:string,titleId:string,userId:string,language:"pt"|"es"){
 await ensureQueue();
 const r=await queryDb(`insert into app_star_language_preferences(unit_id,title_id,language,phone_digits,updated_by)
 select unit_id,id,$3,regexp_replace(coalesce(phone,''),'[^0-9]','','g'),$4 from app_star_collection_titles where unit_id=$1 and id=$2
 on conflict(unit_id,title_id) do update set language=excluded.language,phone_digits=excluded.phone_digits,updated_by=excluded.updated_by,updated_at=now() returning title_id`,[unitId,titleId,language,userId]);
 return Boolean(r.rowCount);
}
