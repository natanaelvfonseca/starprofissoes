import { financialWorkspaceDetail,listFinancialWorkspace } from "@/lib/server/star-financial-workspace";
import { ensureQueue } from "@/lib/server/star-communication";
import { ensureRuntimeSchema,queryDb } from "@/lib/server/db";
import { buildEmployeeRecommendation,defaultEmployeePolicy,parseEmployeePolicy,type EmployeePolicy,type EmployeeRequest } from "@/lib/star-financial-employee";
let ready:Promise<void>|undefined;
function ensureEmployee(){
 return ready??=ensureQueue().then(()=>ensureRuntimeSchema("star-financial-employee-v1",`
 create table if not exists app_star_employee_policy(
 unit_id uuid primary key references app_units(id) on delete restrict,
 max_installments integer not null check(max_installments between 1 and 24),
 max_discount_pct integer not null check(max_discount_pct between 0 and 100),
 updated_by uuid not null references app_users(id),updated_at timestamptz not null default now());
 create table if not exists app_star_employee_runs(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),
 title_id uuid not null references app_star_collection_titles(id),
 request_id uuid not null,requested_by uuid not null references app_users(id),
 request jsonb not null,policy jsonb not null,result jsonb not null,
 mode text not null check(mode in ('rules','model')),
 created_at timestamptz not null default now(),
 unique(unit_id,request_id));
 create index if not exists app_star_employee_runs_title on app_star_employee_runs(unit_id,title_id,created_at desc);
 `)).catch(e=>{ready=undefined;throw e;});
}
function modelConfigured(){return Boolean(process.env.OPENAI_API_KEY&&process.env.STAR_FINANCIAL_FINANCIAL_AI_ENABLED==="true");}
export async function employeePolicy(unitId:string){
 await ensureEmployee();
 const r=await queryDb("select max_installments,max_discount_pct,updated_at::text from app_star_employee_policy where unit_id=$1",[unitId]);
 const row=r.rows[0];
 return {policy:row?{maxInstallments:Number(row.max_installments),maxDiscountPct:Number(row.max_discount_pct)}:defaultEmployeePolicy,configured:!!row,modelConfigured:modelConfigured()};
}
export async function saveEmployeePolicy(unitId:string,userId:string,policy:EmployeePolicy){
 await ensureEmployee();
 await queryDb(`insert into app_star_employee_policy(unit_id,max_installments,max_discount_pct,updated_by)
 values($1,$2,$3,$4) on conflict(unit_id) do update set max_installments=excluded.max_installments,max_discount_pct=excluded.max_discount_pct,updated_by=excluded.updated_by,updated_at=now()`,[unitId,policy.maxInstallments,policy.maxDiscountPct,userId]);
 return employeePolicy(unitId);
}
export async function employeeHistory(unitId:string,titleId:string){
 await ensureEmployee();
 const t=await queryDb("select id from app_star_collection_titles where unit_id=$1 and id=$2",[unitId,titleId]);
 if(!t.rowCount)return null;
 const runs=await queryDb("select id,result,mode,created_at::text from app_star_employee_runs where unit_id=$1 and title_id=$2 order by created_at desc limit 30",[unitId,titleId]);
 return runs.rows;
}
async function modelAdvice(language:"pt"|"es",stage:"review"|"draft",intent:EmployeeRequest["intent"],flags:{hasPromise:boolean;hasReviewIssues:boolean;missingDueDate:boolean;verified:boolean}){
 // No customer identifiers, balances, dates, notes or conversation content leave the CRM.
 if(!modelConfigured())return null;
 try{
 const response=await fetch("https://api.openai.com/v1/chat/completions",{
 method:"POST",headers:{"Authorization":"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},
 body:JSON.stringify({model:process.env.STAR_FINANCIAL_FINANCIAL_AI_MODEL||"gpt-4.1-mini",store:false,max_completion_tokens:240,messages:[
 {role:"system",content:"Você é assistente interno de atendimento de uma escola. Sugira um próximo passo breve, respeitoso e não coercitivo. Não invente condições, números, prazos ou pagamentos. Não redija mensagens de cobrança. Nunca instrua contato não autorizado. Não substitua aprovação humana."},
 {role:"user",content:JSON.stringify({language,stage,intent,...flags})}]}),signal:AbortSignal.timeout(12000)});
 if(!response.ok)return null;
 const data=await response.json();
 const text=data.choices?.[0]?.message?.content;
 return typeof text==="string"&&text.trim()?text.trim().slice(0,1500):null;
 }catch{return null;}
}
export async function runEmployee(unitId:string,userId:string,titleId:string,requestId:string,request:EmployeeRequest){
 await ensureEmployee();
 const prior=await queryDb("select id,result,mode from app_star_employee_runs where unit_id=$1 and title_id=$2 and request_id=$3 and requested_by=$4 and request=$5::jsonb",[unitId,titleId,requestId,userId,JSON.stringify(request)]);
 if(prior.rowCount)return prior.rows[0];
 const detail=await financialWorkspaceDetail(unitId,titleId);
 if(!detail)return null;
 const list=await listFinancialWorkspace(unitId);
 const row=list.rows.find(t=>t.id===titleId);
 if(!row)return null;
 const t=detail.title;
 const current=await employeePolicy(unitId);
 const policy=parseEmployeePolicy(current.policy)??defaultEmployeePolicy;
 const hasPromise=detail.timeline.some(e=>e.kind==="promise")||detail.hasOlder;
 const result=buildEmployeeRecommendation({status:t.status,sourceStatus:t.source_status,amount:t.open_amount,currency:t.currency_code,dueDate:t.due_date,reviewReasons:row.review_reasons,hasPromise},policy,request);
 const advice=row.language?await modelAdvice(row.language,result.stage,request.intent,{hasPromise,hasReviewIssues:row.review_reasons.length>0,missingDueDate:!t.due_date,verified:request.verified}):null;
 const output={...result,advice,language:row.language??request.language,policyConfigured:current.configured};
 const saved=await queryDb(`insert into app_star_employee_runs(unit_id,title_id,request_id,requested_by,request,policy,result,mode)
 select t.unit_id,t.id,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8 from app_star_collection_titles t where t.unit_id=$1 and t.id=$2
 on conflict(unit_id,request_id) do nothing returning id,result,mode`,[unitId,titleId,requestId,userId,JSON.stringify(request),JSON.stringify(policy),JSON.stringify(output),advice?"model":"rules"]);
 if(saved.rowCount)return saved.rows[0];
 const existing=await queryDb("select id,result,mode from app_star_employee_runs where unit_id=$1 and title_id=$2 and request_id=$3 and requested_by=$4 and request=$5::jsonb",[unitId,titleId,requestId,userId,JSON.stringify(request)]);
 return existing.rows[0]??null;
}
