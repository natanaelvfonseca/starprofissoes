import {ensureRuntimeSchema,queryDb} from "@/lib/server/db";
import {ensureStarSheetsSchema,syncSheet} from "@/lib/server/star-sheets";
import {listFinancialWorkspace} from "@/lib/server/star-financial-workspace";
import {emptyDailyCounts,saoPauloDay} from "@/lib/star-daily-portfolio";
let initialized:Promise<void>|undefined;
function ensureDaily(){
 return initialized??=ensureStarSheetsSchema().then(()=>ensureRuntimeSchema("star-daily-portfolio-v1",`
 create table if not exists app_star_daily_portfolio_runs(
 unit_id uuid not null references app_units(id),
 run_day date not null,status text not null check(status in ('running','done','error')),
 started_at timestamptz not null default now(),finished_at timestamptz,
 counts jsonb, sync_result jsonb, error_code text,
 primary key(unit_id,run_day));
 `)).catch(e=>{initialized=undefined;throw e;});
}
export async function getDailyPortfolioStatus(unitId:string){
 await ensureDaily();
 const r=await queryDb("select run_day::text,status,started_at::text,finished_at::text,counts,sync_result,error_code from app_star_daily_portfolio_runs where unit_id=$1 order by run_day desc limit 1",[unitId]);
 return r.rows[0]??null;
}
export async function runDailyPortfolio(){
 await ensureDaily();
 const day=saoPauloDay();
 const sources=await queryDb<{unit_id:string}>("select unit_id from app_star_sheets_sources where active order by unit_id");
 let completed=0,skipped=0,failed=0;
 for(const {unit_id:unit} of sources.rows){
  const claim=await queryDb(`insert into app_star_daily_portfolio_runs(unit_id,run_day,status) values($1,$2,'running')
   on conflict(unit_id,run_day) do update set status='running',started_at=now(),finished_at=null,error_code=null
   where app_star_daily_portfolio_runs.status='error' or
    (app_star_daily_portfolio_runs.status='running' and app_star_daily_portfolio_runs.started_at<now()-interval '30 minutes')
   returning started_at::text as started_at`,[unit,day]);
  if(!claim.rowCount){skipped++;continue;}
  const started=claim.rows[0].started_at;
  try{
   const sync=await syncSheet(unit,null);
   const workspace=await listFinancialWorkspace(unit);
   const counts=emptyDailyCounts();
   for(const row of workspace.rows){
    counts[row.dailyCategory]++;
    if(row.qualification.reviewDue&&row.dailyCategory==="contacted")counts.followupReview++;
    if(row.newlyImported)counts.newlyImported++;
   }
   await queryDb("update app_star_daily_portfolio_runs set status='done',finished_at=now(),counts=$3::jsonb,sync_result=$4::jsonb where unit_id=$1 and run_day=$2 and started_at=$5::timestamptz",[unit,day,JSON.stringify(counts),JSON.stringify(sync),started]);
   completed++;
  }catch{
   await queryDb("update app_star_daily_portfolio_runs set status='error',finished_at=now(),error_code='SYNC_OR_REVIEW_FAILED' where unit_id=$1 and run_day=$2 and started_at=$3::timestamptz",[unit,day,started]);
   failed++;
  }
 }
 return {day,completed,skipped,failed,sendingEnabled:false};
}
