import type {PoolClient} from "pg";
import {queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrOperations,unitLock,requireUnlocked} from "@/lib/server/sdr-operations";
import {defaultSdrControl,effectiveSdrControl,type SdrControl} from "@/lib/sdr-control";
import {SdrError} from "@/lib/server/sdr";
export async function readSdrControl(unit:string,c?:PoolClient){
 const sql="select settings,revision,updated_at from app_sdr_control where unit_id=$1";
 const r=c?await c.query(sql,[unit]):await queryDb(sql,[unit]);
 const row=r.rows[0],settings=effectiveSdrControl(row?.settings,process.env);
 return {settings,revision:row?.revision??0,updatedAt:row?.updated_at??null};
}
export async function getSdrControl(unit:string){
 await ensureSdrOperations();
 const current=await readSdrControl(unit);
 const history=await queryDb("select h.revision,h.settings,h.created_at,u.name actor_name from app_sdr_control_history h left join app_users u on u.id=h.actor_id where h.unit_id=$1 order by h.revision desc limit 10",[unit]);
 return {...current,limits:defaultSdrControl(process.env),history:history.rows};
}
export async function saveSdrControl(unit:string,actor:string,revision:number,settings:SdrControl){
 await ensureSdrOperations();
 const limits=defaultSdrControl(process.env);
 if(settings.hourlyAttempts>limits.hourlyAttempts||settings.perUnitCycle>limits.perUnitCycle)throw new SdrError("Capacidade acima do limite técnico configurado no servidor.",400);
 return withTransaction(async c=>{
  await unitLock(c,unit);await requireUnlocked(c,unit);
  const prior=await readSdrControl(unit,c);
  if(prior.revision!==revision)throw new SdrError("Configuração alterada por outro operador. Atualize a página.",409);
  const next=revision+1;
  await c.query("insert into app_sdr_control(unit_id,settings,revision,updated_by) values($1,$2::jsonb,$3,$4) on conflict(unit_id) do update set settings=excluded.settings,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now()",[unit,JSON.stringify(settings),next,actor]);
  await c.query("insert into app_sdr_control_history(unit_id,revision,settings,actor_id) values($1,$2,$3::jsonb,$4)",[unit,next,JSON.stringify(settings),actor]);
  return readSdrControl(unit,c);
 });
}
