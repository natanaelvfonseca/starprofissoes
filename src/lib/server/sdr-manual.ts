import type {PoolClient} from "pg";
import {queryDb,withTransaction} from "@/lib/server/db";
import {ensureSdrAttendance} from "@/lib/server/sdr-attendance";
import {unitLock,requireUnlocked,campaign,liveEligibility} from "@/lib/server/sdr-operations";
import {assertOwned,state} from "@/lib/server/sdr-channel";
import {requestEvolution} from "@/lib/server/evolution-client";
import {confirmedProviderMessage} from "@/lib/sdr-autonomous";
import {SdrError} from "@/lib/server/sdr";
import type {SdrManualInput} from "@/lib/sdr-manual";

async function loadMember(c:PoolClient,unit:string,id:string){
 const r=await c.query("select m.*,x.full_name,x.state contact_state from app_sdr_members m join app_sdr_list_contacts x on x.unit_id=m.unit_id and x.id=m.contact_id where m.unit_id=$1 and m.id=$2 for update of m",[unit,id]);
 if(!r.rowCount)throw new SdrError("Conversa não encontrada.",404);
 return r.rows[0];
}
async function checkMember(c:PoolClient,unit:string,id:string){
 await requireUnlocked(c,unit);
 const m=await loadMember(c,unit,id);
 const p=await campaign(c,unit,m.campaign_id);
 if(["closed","qualified"].includes(m.state)||m.contact_state==="transferred"||p.status==="closed"||!p.class_available||p.list_status!=="draft")throw new SdrError("Contato encerrado, transferido ou turma indisponível.",409);
 if(await liveEligibility(c,unit,m.phone))throw new SdrError("Contato não elegível para envio.",409);
 if((await c.query("select 1 from app_sdr_dispatches where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,id])).rowCount)throw new SdrError("Há um envio da IA pendente de verificação.",409);
 return m;
}
async function channel(c:PoolClient,unit:string,checkState=true){
 const r=await c.query("select session_name from app_sdr_whatsapp_connections where unit_id=$1 and enabled and webhook_configured_at is not null for share",[unit]);
 if(!r.rowCount)throw new SdrError("Conecte o WhatsApp SDR da unidade.",409);
 const name=r.rows[0].session_name as string;
 await assertOwned(c,unit,name);
 if(checkState&&await state(name)!=="connected")throw new SdrError("WhatsApp SDR desconectado.",409);
 return name;
}
async function recordSent(c:PoolClient,unit:string,m:any,row:any,actor:string,verified:boolean){
 // Preserve suppression/transfer if the user is reconciling a previous, uncertain attempt.
 const terminal=["closed","qualified"].includes(m.state)||m.contact_state==="transferred";
 const inbound=await c.query("select 1 from app_sdr_inbound_messages where unit_id=$1 and member_id=$2 limit 1",[unit,m.id]);
 const next=inbound.rowCount||["conversation","followup"].includes(m.state)?"conversation":"contacted";
 await c.query("insert into app_sdr_memory_events(unit_id,member_id,request_id,kind,body,outcome,actor_id) values($1,$2,$3,'interaction',$4,$5,$6) on conflict(member_id,request_id) do nothing",[unit,m.id,row.id,"Humano: "+row.body,terminal?m.state:next,actor]);
 if(!terminal){
  await c.query("update app_sdr_inbound_messages set media_status='reviewed' where unit_id=$1 and member_id=$2 and media_status in ('pending','failed') and created_at<=$3",[unit,m.id,row.created_at]);
  // A response received after the uncertain attempt must remain queued on reconciliation.
  await c.query("update app_sdr_jobs set state='cancelled',reason='human_message',completed_at=now() where unit_id=$1 and member_id=$2 and state in ('queued','review') and ($3::boolean=false or created_at<=$4)",[unit,m.id,verified,row.created_at]);
  await c.query("update app_sdr_members set state=$3,human_paused=true,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id,next]);
  await c.query("update app_sdr_list_contacts set state=$3,reason='human_message' where unit_id=$1 and id=$2",[unit,m.contact_id,next]);
 }
}
export async function mutateSdrManual(unit:string,actor:string,input:SdrManualInput){
 await ensureSdrAttendance();
 if(input.action==="resolveManual"){
  return withTransaction(async c=>{
   await unitLock(c,unit);await requireUnlocked(c,unit);
   const m=await loadMember(c,unit,input.memberId);
   const found=await c.query("select * from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and id=$3 for update",[unit,m.id,input.messageId]);
   const row=found.rows[0];if(!row)throw new SdrError("Envio não encontrado.",404);
   if(row.state===input.resolution)return {status:row.state,replayed:true};
   if(row.state!=="uncertain")throw new SdrError("Somente envios incertos podem ser conferidos.",409);
   await c.query("update app_sdr_manual_messages set state=$3,resolved_by=$4,resolved_at=now(),reason='operator_verified' where unit_id=$1 and id=$2",[unit,row.id,input.resolution,actor]);
   if(input.resolution==="verified_sent")await recordSent(c,unit,m,row,actor,true);
   return {status:input.resolution,replayed:false};
  });
 }
 const reserved=await withTransaction(async c=>{
  await unitLock(c,unit);await requireUnlocked(c,unit);
  const prior=await c.query("select id,member_id,body,actor_id,state from app_sdr_manual_messages where unit_id=$1 and request_id=$2 for update",[unit,input.requestId]);
  if(prior.rowCount){
   const row=prior.rows[0];
   if(row.member_id!==input.memberId||row.body!==input.message||row.actor_id!==actor)throw new SdrError("Solicitação de envio já utilizada.",409);
   return {id:row.id as string,status:row.state as string,replayed:true};
  }
  const m=await checkMember(c,unit,input.memberId);
  if((await c.query("select 1 from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and state in ('reserved','uncertain')",[unit,m.id])).rowCount)throw new SdrError("Confira o envio anterior antes de enviar novamente.",409);
  const name=await channel(c,unit,false);
  const r=await c.query("insert into app_sdr_manual_messages(unit_id,member_id,request_id,actor_id,body,session_name,state) values($1,$2,$3,$4,$5,$6,'reserved') returning id",[unit,m.id,input.requestId,actor,input.message,name]);
  await c.query("update app_sdr_members set human_paused=true,updated_at=now() where unit_id=$1 and id=$2",[unit,m.id]);
  return {id:r.rows[0].id as string,status:"reserved",replayed:false};
 });
 if(reserved.replayed)return reserved;
 let attempted=false;
 try{
  return await withTransaction(async c=>{
   await unitLock(c,unit);
   const m=await checkMember(c,unit,input.memberId);
   const r=await c.query("select * from app_sdr_manual_messages where unit_id=$1 and member_id=$2 and id=$3 and state='reserved' for update",[unit,m.id,reserved.id]);
   const row=r.rows[0];if(!row||!m.human_paused)throw new SdrError("Envio não disponível.",409);
   const name=await channel(c,unit);
   if(name!==row.session_name)throw new SdrError("A conexão foi alterada.",409);
   const payload=process.env.EVOLUTION_TEXT_PAYLOAD_MODE==="legacy"?{number:m.phone,textMessage:{text:row.body}}:{number:m.phone,text:row.body};
   attempted=true;
   const response=await requestEvolution("/message/sendText/"+encodeURIComponent(name),{method:"POST",body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
   const providerId=confirmedProviderMessage(response);
   if(!providerId)throw Error("unconfirmed_provider");
   await c.query("update app_sdr_manual_messages set state='sent',provider_id=$3,completed_at=now() where unit_id=$1 and id=$2",[unit,row.id,providerId]);
   await recordSent(c,unit,m,row,actor,false);
   return {id:row.id,status:"sent",replayed:false};
  });
 }catch(e){
  const status=attempted?"uncertain":"failed";
  await queryDb("update app_sdr_manual_messages set state=$3,reason=$4,completed_at=now() where unit_id=$1 and id=$2 and state='reserved'",[unit,reserved.id,status,attempted?"verify_before_retry":"not_attempted"]).catch(()=>undefined);
  // A commit response may have been lost. Return the durable state if known, never retry the provider.
  const r=await queryDb("select state from app_sdr_manual_messages where unit_id=$1 and id=$2",[unit,reserved.id]).catch(()=>null);
  return {id:reserved.id,status:r?.rows[0]?.state??"uncertain",replayed:false};
 }
}
