import {turnBatch} from "@/lib/star-conversation-turn";
import {generateContextualReply} from "@/lib/server/star-contextual-model";
import {inboxFinancialContext} from "@/lib/server/star-received-inbox";
import {employeePolicy} from "@/lib/server/star-financial-employee";
import {ensureInboxControl} from "@/lib/server/star-inbox-control";
import {inboxControlLock} from "@/lib/star-inbox-control";
import {ensureInbox} from "@/lib/server/star-received-inbox";
import {ensureWorkspace} from "@/lib/server/star-financial-workspace";
import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {replyToStarPilot,readExistingFinancialChat} from "@/lib/server/star-evolution";
import {type PilotMessage} from "@/lib/star-pilot-response";
let ready:Promise<void>|undefined;
function ensurePilot(){
 return ready??=Promise.all([ensureInbox(),ensureWorkspace(),ensureInboxControl()]).then(()=>ensureRuntimeSchema("star-pilot-replies-v2",`
 create table if not exists app_star_pilot_outreach(
 id uuid primary key default gen_random_uuid(),unit_id uuid not null references app_units(id),title_id uuid not null references app_star_collection_titles(id),
 session_name text not null,phone_digits text not null,language text not null check(language='es'),body text not null,consent_basis text not null,
 state text not null check(state in ('reserved','attempting','accepted','unconfirmed','skipped')),provider_id text,provider_ack integer,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(unit_id,title_id),unique(unit_id,phone_digits));
 create table if not exists app_star_pilot_replies(
 pilot_id uuid primary key references app_star_pilot_outreach(id),unit_id uuid not null references app_units(id),
 inbound_id uuid not null references app_star_inbox_messages(id),state text not null check(state in ('review','stop','attempting','accepted','unconfirmed')),
 reason text not null,body text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
 create table if not exists app_star_conversation_turns(
 pilot_id uuid not null references app_star_pilot_outreach(id),unit_id uuid not null references app_units(id),
 inbound_id uuid not null references app_star_inbox_messages(id),state text not null check(state in ('generating','model_error','attempting','accepted','unconfirmed','review','stop','handoff','superseded')),
 reason text not null,body text,summary text,attempts integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(pilot_id,inbound_id));
 `)).catch(e=>{ready=undefined;throw e;});
}
export async function pilotReplyStatus(unitId:string,chat:string){
 await ensurePilot();
 const r=await queryDb(`select r.state,r.reason,r.created_at::text,r.summary from app_star_conversation_turns r join app_star_pilot_outreach p on p.id=r.pilot_id and p.unit_id=r.unit_id join app_star_whatsapp_connections w on w.unit_id=p.unit_id and w.session_name=p.session_name where r.unit_id=$1 and p.phone_digits||'@c.us'=$2 order by r.created_at desc limit 1`,[unitId,chat]);
 if(r.rowCount)return r.rows[0];
 const old=await queryDb(`select r.state,r.reason,r.created_at::text from app_star_pilot_replies r join app_star_pilot_outreach p on p.id=r.pilot_id and p.unit_id=r.unit_id join app_star_whatsapp_connections w on w.unit_id=p.unit_id and w.session_name=p.session_name where r.unit_id=$1 and p.phone_digits||'@c.us'=$2`,[unitId,chat]);
 return old.rows[0]??null;
}
type Pilot={id:string;unit_id:string;title_id:string;session_name:string;phone_digits:string;provider_id:string;language:"es"|"pt"};
const historySql=`select id,body,has_media,direction,message_at::text,provider_id from app_star_inbox_conversation_messages where unit_id=$1 and session_name=$2 and conversation_id=$3 order by message_at,case when provider_id=$4 then 0 else 1 end,id limit 501`;
const params=(p:Pilot)=>[p.unit_id,p.session_name,p.phone_digits+"@c.us",p.provider_id];
const pausedSql=`select bool_or(c.paused) as paused from app_star_inbox_control c where c.unit_id=$1 and c.session_name=$2 and (c.chat_id=$3 or exists(select 1 from app_star_inbox_contacts x where x.unit_id=c.unit_id and x.session_name=c.session_name and x.chat_id=c.chat_id and x.phone='+'||split_part($3,'@',1)))`;
export async function runPilotReplies(){
 await ensurePilot();
 const totals={accepted:0,unconfirmed:0,review:0,stop:0,model_error:0,handoff:0,superseded:0};
 // Generation has no external side effect; recover abandoned model calls only.
 await queryDb("update app_star_conversation_turns set state='model_error',reason='Geração interrompida',updated_at=now() where state='generating' and updated_at<now()-interval '5 minutes'");
 const candidates=await queryDb<Pilot>(`select p.id,p.unit_id,p.title_id,p.session_name,p.phone_digits,p.provider_id,p.language from app_star_pilot_outreach p
 join app_star_whatsapp_connections w on w.unit_id=p.unit_id and w.session_name=p.session_name and w.state='ready'
 join app_star_collection_titles t on t.id=p.title_id and t.unit_id=p.unit_id
 where p.state='accepted' and p.provider_id is not null and p.created_at>=now()-interval '7 days'
 and t.status='open' and t.source_status is distinct from 'not_returned'
 and regexp_replace(coalesce(t.phone,''),'[^0-9]','','g')=p.phone_digits
 and (select count(*) from app_star_collection_titles x where x.unit_id=t.unit_id and regexp_replace(coalesce(x.phone,''),'[^0-9]','','g')=p.phone_digits)=1
 and not exists(select 1 from app_star_pilot_replies r where r.pilot_id=p.id and r.state in ('stop','review','attempting','unconfirmed'))
 and not exists(select 1 from app_star_conversation_turns r where r.pilot_id=p.id and r.state in ('stop','review','handoff','attempting','unconfirmed','generating'))
 and not exists(select 1 from app_star_inbox_control c where c.unit_id=p.unit_id and c.session_name=p.session_name and (c.chat_id=p.phone_digits||'@c.us' or exists(select 1 from app_star_inbox_contacts x where x.unit_id=c.unit_id and x.session_name=c.session_name and x.chat_id=c.chat_id and x.phone='+'||p.phone_digits)) and c.paused)
 and not exists(select 1 from app_star_qualification_events q where q.unit_id=p.unit_id and q.title_id=p.title_id)
 and not exists(select 1 from app_star_financial_entries e where e.unit_id=p.unit_id and e.title_id=p.title_id and e.kind='outbound')
 and not exists(select 1 from app_star_imported_messages i where i.unit_id=p.unit_id and i.title_id=p.title_id and i.intent in ('opt_out','wrong_number','dispute','paid_claim'))
 order by p.created_at,p.id limit 10`);
 for(const p of candidates.rows){
  const chat=p.phone_digits+"@c.us";
  const lock=inboxControlLock(p.unit_id,p.session_name,chat);
  const claim=await withTransaction(async c=>{
   await c.query("select pg_advisory_xact_lock(hashtext($1))",[lock]);
   if((await c.query(pausedSql,params(p).slice(0,3))).rows[0]?.paused)return null;
   const history=await c.query<PilotMessage>(historySql,params(p));
   const turn=turnBatch(history.rows,p.provider_id);
   if(!turn)return null;
   const state=turn.stop?"stop":turn.review?"review":"generating";
   const reason=turn.stop?"Pedido de interrupção ou número incorreto":turn.review?"Contestação, pagamento informado ou anexo; conferência humana":"Processando mensagens agrupadas";
   const inserted=await c.query(`insert into app_star_conversation_turns(pilot_id,unit_id,inbound_id,state,reason)
    values($1,$2,$3,$4,$5) on conflict(pilot_id,inbound_id) do update set state='generating',reason=excluded.reason,attempts=app_star_conversation_turns.attempts+1,updated_at=now()
    where app_star_conversation_turns.state='model_error' and app_star_conversation_turns.attempts<3 and app_star_conversation_turns.updated_at<now()-interval '1 minute' and excluded.state='generating' returning state`,[p.id,p.unit_id,turn.last.id,state,reason]);
   return inserted.rowCount?{turn,state}:null;
  });
  if(!claim)continue;
  const id=claim.turn.last.id;
  const update=async(state:string,reason:string,body:string|null=null,summary:string|null=null)=>queryDb("update app_star_conversation_turns set state=$3,reason=$4,body=$5,summary=$6,updated_at=now() where pilot_id=$1 and inbound_id=$2",[p.id,id,state,reason,body,summary]);
  if(claim.state==="stop"||claim.state==="review"){totals[claim.state]++;continue;}
  const context=await inboxFinancialContext(p.unit_id,chat).catch(()=>null);
  if(!context||context.candidate?.id!==p.title_id||context.candidate.financialStatus!=="open"||!context.candidate.language){await update("review","Cadastro ou idioma exige conferência");totals.review++;continue;}
  const policy=await employeePolicy(p.unit_id).catch(()=>null);
  if(!policy){await update("model_error","Política indisponível");totals.model_error++;continue;}
  const result=await generateContextualReply(context,context.candidate.language,policy,claim.turn.turns);
  if(!result){await update("model_error","Modelo indisponível ou resposta inválida");totals.model_error++;continue;}
  if(result.action==="stop"){await update("stop","Interrupção identificada pelo modelo",null,result.summary);totals.stop++;continue;}
  if(!result.text){await update("handoff","Solicitação registrada para a secretaria",null,result.summary);totals.handoff++;continue;}
  // A human action or newer inbound supersedes a generated turn before transmission.
  try{
   const remote=await readExistingFinancialChat(p.unit_id,p.phone_digits);
   const recent=Array.isArray(remote.messages)?remote.messages:[];
   const last=claim.turn.last;
   const inbound=recent.find(m=>m.fromMe===false&&typeof m.id==="string"&&m.id.split("_").slice(2).join("_")===last.provider_id.split("_").slice(2).join("_"));
   const newerInbound=recent.some(m=>m.fromMe===false&&Number(m.timestamp)*1000>Date.parse(last.message_at));
   const newerOutbound=recent.some(m=>m.fromMe===true&&Number(m.timestamp)*1000>Date.parse(last.message_at));
   if(remote.session!==p.session_name||!inbound||typeof inbound.id!=="string"||inbound.id.split("_").slice(2).join("_")!==last.provider_id.split("_").slice(2).join("_")||inbound.body!==last.body||newerInbound||newerOutbound){await update("superseded","Histórico mudou antes do envio");totals.superseded++;continue;}
  }catch{await update("model_error","Conexão indisponível antes do envio");totals.model_error++;continue;}
  // Durable claim before external side effect. No automatic resend after ambiguous transport.
  await update("attempting","Resposta contextual preparada",result.text,result.summary);
  let state:"accepted"|"unconfirmed"|"superseded"|"handoff"="unconfirmed";
  try{
   state=await withTransaction(async c=>{
    await c.query("select pg_advisory_xact_lock(hashtext($1))",[lock]);
    if((await c.query(pausedSql,params(p).slice(0,3))).rows[0]?.paused)return "superseded" as const;
    const h=await c.query<PilotMessage>(historySql,params(p));const turn=turnBatch(h.rows,p.provider_id);
    if(!turn||turn.last.id!==id||turn.stop||turn.review)return "superseded" as const;
    const current=await c.query("select 1 from app_star_collection_titles where id=$1 and unit_id=$2 and status='open' and source_status is distinct from 'not_returned' and regexp_replace(coalesce(phone,''),'[^0-9]','','g')=$3",[p.title_id,p.unit_id,p.phone_digits]);
    if(!current.rowCount)return "superseded" as const;
    const sent=await replyToStarPilot(p.unit_id,p.session_name,chat,result.text);
    return sent.response.ok?(result.action==="handoff"?"handoff":"accepted"):"unconfirmed";
   });
  }catch{}
  await update(state,state==="handoff"?"Conclusão ou conferência registrada para a secretaria":state==="accepted"?"Resposta contextual aceita pelo WhatsApp":state==="superseded"?"Nova mensagem ou pausa humana":"Resultado do envio não confirmado",result.text,result.summary);
  totals[state]++;
  if(state==="unconfirmed")break;
 }
 return totals;
}
