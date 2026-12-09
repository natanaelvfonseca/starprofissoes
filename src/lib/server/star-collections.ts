import { prepareCollectionImport } from "@/lib/star-sheet-import";
import type { QueryResultRow } from "pg";
import { ensureRuntimeSchema, queryDb, withTransaction } from "@/lib/server/db";

let initialization:Promise<void>|null=null;
export function ensureStarCollectionsSchema(){
 initialization??=ensureRuntimeSchema("star-collections-v1",`
 create table if not exists app_star_collection_imports(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references app_units(id) on delete restrict,
  source text not null check (source in ('csv','google_sheets')),
  source_reference text,
  total_rows integer not null,
  imported_rows integer not null,
  skipped_rows integer not null,
  created_by uuid references app_users(id),
  created_at timestamptz not null default now()
 );
 create index if not exists app_star_imports_unit_idx on app_star_collection_imports(unit_id,created_at desc);
 create table if not exists app_star_collection_titles(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references app_units(id) on delete restrict,
  external_key text not null,
  source text not null,
  contract_reference text,
  student_name text not null,
  responsible_name text,
  document_digits text,
  phone text,
  course_name text,
  class_name text,
  installment_reference text,
  due_date date not null,
  original_amount numeric(14,2) not null check(original_amount>=0),
  open_amount numeric(14,2) not null check(open_amount>=0),
  status text not null default 'open' check(status in ('open','paid','disputed','cancelled','unverified')),
  source_status text,
  source_row jsonb not null default '{}'::jsonb,
  last_import_id uuid references app_star_collection_imports(id) on delete set null,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(unit_id,external_key)
 );
 create index if not exists app_star_titles_queue_idx on app_star_collection_titles(unit_id,status,due_date);
 create index if not exists app_star_titles_name_idx on app_star_collection_titles(unit_id,lower(student_name));
 create table if not exists app_star_collection_actions(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references app_units(id) on delete restrict,
  title_id uuid not null references app_star_collection_titles(id) on delete cascade,
  action_type text not null check(action_type in ('contact','note','promise','dispute','payment_confirmed')),
  description text not null default '',
  promised_amount numeric(14,2),
  promised_date date,
  created_by uuid not null references app_users(id),
  created_at timestamptz not null default now()
 );
 create index if not exists app_star_actions_title_idx on app_star_collection_actions(title_id,created_at desc);
 `).then(()=>ensureRuntimeSchema("star-collections-undated-v2",`alter table app_star_collection_titles alter column due_date drop not null;`))
 .then(()=>ensureRuntimeSchema("star-collections-currency-v3",`
    alter table app_star_collection_titles add column if not exists currency_code text not null default 'BRL';
    alter table app_star_collection_titles alter column original_amount drop not null;
    alter table app_star_collection_titles alter column open_amount drop not null;
    do $$ begin
      if not exists (select 1 from pg_constraint where conname='app_star_collection_currency_check') then
        alter table app_star_collection_titles add constraint app_star_collection_currency_check
          check(currency_code in ('BRL','ARS','UNKNOWN'));
      end if;
    end $$;
 `))
 .then(()=>ensureRuntimeSchema("star-collections-action-currency-v4",`
    alter table app_star_collection_actions add column if not exists currency_code text not null default 'BRL';
 `))
 .then(()=>ensureRuntimeSchema("star-collections-action-idempotency-v5",`
    alter table app_star_collection_actions add column if not exists request_id uuid;
    create unique index if not exists app_star_actions_request_idx on app_star_collection_actions(unit_id,request_id);
 `))
 .catch(err=>{initialization=null;throw err;});
 return initialization;
}
export async function importCollectionCsv(unitId:string,userId:string|null,csv:string,source:"csv"|"google_sheets",sourceReference:string|null){
 const prepared=prepareCollectionImport(csv,source,sourceReference);
 const {parsed,invalid,ignored}=prepared;
 await ensureStarCollectionsSchema();
 return withTransaction(async client=>{
  const log=await client.query<{id:string}>(`insert into app_star_collection_imports(unit_id,source,source_reference,total_rows,imported_rows,skipped_rows,created_by)
   values($1,$2,$3,$4,$5,$6,$7) returning id`,[unitId,source,sourceReference,prepared.total,prepared.applied,invalid+ignored,userId]);
  const logId=log.rows[0].id;
  let applied=0;
  for(const item of parsed){if(!item)continue;
   await client.query(`insert into app_star_collection_titles(
    unit_id,external_key,source,contract_reference,student_name,responsible_name,document_digits,phone,course_name,class_name,
    installment_reference,due_date,original_amount,open_amount,currency_code,status,source_status,source_row,last_import_id)
    values($1,$2,$3,nullif($4,''),$5,nullif($6,''),nullif($7,''),nullif($8,''),nullif($9,''),nullif($10,''),nullif($11,''),$12,$13,$14,$15,$16,nullif($17,''),$18::jsonb,$19)
    on conflict(unit_id,external_key) do update set source=excluded.source,contract_reference=excluded.contract_reference,
    student_name=excluded.student_name,responsible_name=excluded.responsible_name,phone=excluded.phone,
    course_name=excluded.course_name,class_name=excluded.class_name,document_digits=excluded.document_digits,
    installment_reference=excluded.installment_reference,due_date=excluded.due_date,original_amount=excluded.original_amount,
    open_amount=excluded.open_amount,currency_code=excluded.currency_code,status=case when app_star_collection_titles.status in ('paid','cancelled','disputed') and excluded.status in ('open','unverified') then app_star_collection_titles.status else excluded.status end,source_status=excluded.source_status,
    source_row=excluded.source_row,last_import_id=excluded.last_import_id,updated_at=now()`,
    [unitId,item.externalKey,source,item.contract,item.student,item.responsible,item.document,item.phone,item.course,item.className,item.installment,item.due,item.original,item.open,item.currency,item.status,item.statusRaw || (source==='google_sheets'?'reported_by_sheet':''),JSON.stringify(item.row),logId]);
   applied++;
  }
  // Não retomar = pago: parcelas ausentes na última sincronização exigem conferência,
  // nunca cobrança automática. Limita o ajuste ao MESMO Google Sheet e unidade.
  let requiresReview=0;
  if(source==="google_sheets" && sourceReference){
   const stale=await client.query(`update app_star_collection_titles t
      set status='unverified',source_status='not_returned',updated_at=now()
      from app_star_collection_imports previous
      where t.last_import_id=previous.id and t.unit_id=$1 and t.source='google_sheets'
        and previous.source_reference=$2 and t.last_import_id<>$3 and t.status in ('open','unverified') and t.source_status is distinct from 'not_returned'
      returning t.id`,[unitId,sourceReference,logId]);
   requiresReview=stale.rowCount??0;
  }
  return {importId:logId,total:prepared.total,applied,skipped:invalid+ignored,withoutAmount:ignored,
    amountToReview:prepared.amountToReview,currencyToReview:prepared.currencyToReview,invalid,requiresReview};
 });
}
type SummaryRow=QueryResultRow&{
 overdue_count:string;overdue_amount:string;imported_rows:string;promises_today:string;unverified_count:string;
 undated_count:string;active_count:string;reported_brl:string;reported_ars:string;
 amount_to_review:string;currency_to_review:string;
};
export type CollectionListOptions={
 search?:string;overdueOnly?:boolean;currency?:string;page?:number;pageSize?:number;summaryOnly?:boolean;
};
export async function getCollections(unitId:string,options:CollectionListOptions={}){
 await ensureStarCollectionsSchema();
 const summaryResult=await queryDb<SummaryRow>(`select
   count(distinct coalesce(nullif(document_digits,''),lower(student_name)))
     filter(where status='open' and due_date<current_date and source_status is distinct from 'not_returned')::text overdue_count,
   coalesce(sum(open_amount) filter(where status='open' and currency_code='BRL'
     and due_date<current_date and source_status is distinct from 'not_returned'),0)::text overdue_amount,
   count(*)::text imported_rows,
   count(*) filter(where status='unverified' and source_status is distinct from 'not_returned')::text unverified_count,
   count(*) filter(where due_date is null and status in ('open','unverified')
     and source_status is distinct from 'not_returned')::text undated_count,
   count(*) filter(where status in ('open','unverified')
     and source_status is distinct from 'not_returned')::text active_count,
   coalesce(sum(open_amount) filter(where currency_code='BRL' and status in ('open','unverified')
     and source_status is distinct from 'not_returned'),0)::text reported_brl,
   coalesce(sum(open_amount) filter(where currency_code='ARS' and status in ('open','unverified')
     and source_status is distinct from 'not_returned'),0)::text reported_ars,
   count(*) filter(where open_amount is null and status in ('open','unverified')
     and source_status is distinct from 'not_returned')::text amount_to_review,
   count(*) filter(where currency_code='UNKNOWN' and status in ('open','unverified')
     and source_status is distinct from 'not_returned')::text currency_to_review,
   (select count(*)::text from app_star_collection_actions a where a.unit_id=$1 and a.action_type='promise' and a.promised_date=current_date) promises_today
   from app_star_collection_titles where unit_id=$1`,[unitId]);
 const s=summaryResult.rows[0];
 const summary={
   overdueCount:Number(s?.overdue_count??0),overdueAmount:Number(s?.overdue_amount??0),recoveredAmount:0,
   promisesToday:Number(s?.promises_today??0),importedRows:Number(s?.imported_rows??0),
   unverifiedCount:Number(s?.unverified_count??0),undatedCount:Number(s?.undated_count??0),
   activeCount:Number(s?.active_count??0),reportedBRL:Number(s?.reported_brl??0),
   reportedARS:Number(s?.reported_ars??0),amountToReview:Number(s?.amount_to_review??0),
   currencyToReview:Number(s?.currency_to_review??0),
 };
 if(options.summaryOnly)return {summary,titles:[],imports:[],pagination:{page:1,pageSize:0,total:0,pages:0}};
 const search=(options.search??'').trim().slice(0,120);
 const currency=['BRL','ARS','UNKNOWN'].includes(options.currency??'')?options.currency:'';
 const onlyOverdue=options.overdueOnly===true;
 const pageSize=Math.min(100,Math.max(10,Math.floor(options.pageSize??50)));
 const page=Math.min(10000,Math.max(1,Math.floor(options.page??1)));
 const where=`where unit_id=$1
   and (not $2::bool or (status in ('open','unverified') and due_date<current_date))
   and ($3::text='' or student_name ilike '%'||$3||'%'
     or coalesce(responsible_name,'') ilike '%'||$3||'%'
     or coalesce(phone,'') like '%'||$3||'%'
     or coalesce(course_name,'') ilike '%'||$3||'%')
   and ($4::text='' or currency_code=$4)`;
 const [count,items,history]=await Promise.all([
  queryDb<{total:string}>(`select count(*)::text total from app_star_collection_titles ${where}`,[unitId,onlyOverdue,search,currency]),
  queryDb(`select id,student_name,responsible_name,phone,course_name,class_name,due_date::text,
    open_amount::float8,currency_code,coalesce(source_row->>'deve',source_row->>'valor','') as amount_original,
    status,(current_date-due_date)::int as overdue_days,source
    from app_star_collection_titles ${where}
    order by case when status='open' then 0 when status='unverified' then 1 else 2 end,
      due_date asc nulls last,student_name asc,id asc limit $5 offset $6`,[unitId,onlyOverdue,search,currency,pageSize,(page-1)*pageSize]),
  queryDb(`select source,source_reference,total_rows,imported_rows,skipped_rows,created_at::text
    from app_star_collection_imports where unit_id=$1 order by created_at desc limit 5`,[unitId]),
 ]);
 const total=Number(count.rows[0]?.total??0);
 return {summary,titles:items.rows,imports:history.rows,
   pagination:{page,pageSize,total,pages:Math.ceil(total/pageSize)}};
}
