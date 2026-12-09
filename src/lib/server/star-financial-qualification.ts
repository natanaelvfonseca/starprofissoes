import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {ensureQueue} from "@/lib/server/star-communication";
import {allowedStageChange,qualificationStatus,type Stage} from "@/lib/star-financial-qualification";
let ready:Promise<void>|undefined;
export function ensureQualification(){
 return ready??=ensureQueue().then(()=>ensureRuntimeSchema("star-financial-qualification-v1",`
 create table if not exists app_star_qualification_events(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references app_units(id),
 title_id uuid not null references app_star_collection_titles(id),
 stage text not null check(stage in ('new','waiting','responded','interested','secretary','agreement','settled','no_return','disputed','wrong_number','suspended','payment_review')),
 reason text not null check(char_length(reason) between 4 and 1000),
 created_by uuid not null references app_users(id),created_at timestamptz not null default now(),
 request_id uuid not null,unique(unit_id,request_id));
 create index if not exists app_star_qualification_events_title_idx on app_star_qualification_events(unit_id,title_id,created_at desc,id desc);
 `)).catch(e=>{ready=undefined;throw e;});
}
export async function saveQualification(unitId:string,titleId:string,userId:string,requestId:string,stage:Stage,reason:string,manager:boolean){
 await ensureQualification();
 return withTransaction(async c=>{
 await c.query("select pg_advisory_xact_lock(hashtext($1))",["star-qualification:"+unitId+":"+titleId]);
 const t=await c.query("select id,status from app_star_collection_titles where unit_id=$1 and id=$2",[unitId,titleId]);
 if(!t.rowCount)return {ok:false,error:"Título não encontrado."};
 const existing=await c.query("select id,title_id,stage,reason,created_by from app_star_qualification_events where unit_id=$1 and request_id=$2",[unitId,requestId]);
 if(existing.rowCount){const x=existing.rows[0];return x.title_id===titleId&&x.stage===stage&&x.reason===reason&&x.created_by===userId?{ok:true}:{ok:false,error:"Solicitação conflitante."};}
 const prior=await c.query("select stage,created_at::text from app_star_qualification_events where unit_id=$1 and title_id=$2 order by created_at desc,id desc limit 1",[unitId,titleId]);
 const stats=await c.query("select max(created_at) filter(where kind='inbound')::text as inbound,max(created_at) filter(where kind='outbound')::text as outbound,count(*) filter(where kind='outbound')::int as attempts from app_star_financial_entries where unit_id=$1 and title_id=$2",[unitId,titleId]);
 const p=prior.rows[0],a=stats.rows[0];
 const from=qualificationStatus({stage:p?.stage??null,stageAt:p?.created_at??null,lastInbound:a.inbound,lastOutbound:a.outbound,outboundCount:a.attempts,financialStatus:t.rows[0].status,reviewReasons:[]}).stage;
 if(!allowedStageChange(from,stage,manager,t.rows[0].status))return {ok:false,error:"Transição não autorizada ou pagamento ainda não conciliado."};
 await c.query("insert into app_star_qualification_events(unit_id,title_id,stage,reason,created_by,request_id) values($1,$2,$3,$4,$5,$6)",[unitId,titleId,stage,reason,userId,requestId]);
 return {ok:true};
 });
}
