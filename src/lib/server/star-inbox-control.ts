import {ensureInbox} from "@/lib/server/star-received-inbox";
import {ensureRuntimeSchema,queryDb,withTransaction} from "@/lib/server/db";
import {inboxControlLock,isManualReplyBlocked,parseManualReply} from "@/lib/star-inbox-control";
import {replyToStarPilot} from "@/lib/server/star-evolution";
let ready:Promise<void>|undefined;
export function ensureInboxControl(){
 return ready??=ensureInbox().then(()=>ensureRuntimeSchema("star-inbox-control-v1",`
 create table if not exists app_star_inbox_control(
 unit_id uuid not null references app_units(id),session_name text not null,chat_id text not null,
 paused boolean not null default true,owner_id uuid references app_users(id),updated_by uuid not null references app_users(id),
 updated_at timestamptz not null default now(),primary key(unit_id,session_name,chat_id));
 create table if not exists app_star_manual_replies(
 unit_id uuid not null references app_units(id),session_name text not null,chat_id text not null,
 request_id uuid not null,created_by uuid not null references app_users(id),body text not null,
 state text not null check(state in ('attempting','accepted','unconfirmed')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(unit_id,request_id));
 `)).catch(e=>{ready=undefined;throw e;});
}
async function existing(unitId:string,chat:string){
 await ensureInboxControl();
 const r=await queryDb<{session_name:string;state:string}>(`select w.session_name,w.state from app_star_whatsapp_connections w
 where w.unit_id=$1 and exists(select 1 from app_star_inbox_conversation_messages m where m.unit_id=w.unit_id and m.session_name=w.session_name and m.conversation_id=$2)`,[unitId,chat]);
 return r.rows[0]??null;
}
export async function inboxControlStatus(unitId:string,chat:string,userId:string){
 const w=await existing(unitId,chat);if(!w)return null;
 const c=await queryDb(`select c.paused,c.owner_id,u.name as owner_name from app_star_inbox_control c left join app_users u on u.id=c.owner_id where c.unit_id=$1 and c.session_name=$2 and (c.chat_id=$3 or ($3 like '%@c.us' and exists(select 1 from app_star_inbox_contacts x where x.unit_id=c.unit_id and x.session_name=c.session_name and x.chat_id=c.chat_id and x.phone='+'||split_part($3,'@',1)))) order by c.paused desc,(c.chat_id=$3) desc,c.updated_at desc limit 1`,[unitId,w.session_name,chat]);
 const inbound=await queryDb<{body:string;has_media:boolean}>(`select body,has_media from app_star_inbox_conversation_messages where unit_id=$1 and session_name=$2 and conversation_id=$3 and direction='inbound' order by message_at,id limit 5001`,[unitId,w.session_name,chat]);
 const row=c.rows[0];
 const blocked=!inbound.rowCount||inbound.rows.length>5000||isManualReplyBlocked(inbound.rows);
 return {paused:row?.paused===true,ownerName:row?.owner_name??null,mine:row?.owner_id===userId,canReply:w.state==="ready"&&/^\d{10,15}@c\.us$/.test(chat)&&!blocked,blocked};
}
export async function setInboxControl(unitId:string,chat:string,userId:string,action:"pause"|"assume"|"resume"){
 const w=await existing(unitId,chat);if(!w)return null;
 await withTransaction(async c=>{
  await c.query("select pg_advisory_xact_lock(hashtext($1))",[inboxControlLock(unitId,w.session_name,chat)]);
  if(chat.endsWith("@c.us"))await c.query(`update app_star_inbox_control c set paused=$4,owner_id=case when $5='assume' then $6::uuid when $5='resume' then null else c.owner_id end,updated_by=$6,updated_at=now()
   where c.unit_id=$1 and c.session_name=$2 and c.chat_id like '%@lid' and exists(select 1 from app_star_inbox_contacts x where x.unit_id=c.unit_id and x.session_name=c.session_name and x.chat_id=c.chat_id and x.phone='+'||split_part($3,'@',1))`,[unitId,w.session_name,chat,action!=="resume",action,userId]);
  await c.query(`insert into app_star_inbox_control(unit_id,session_name,chat_id,paused,owner_id,updated_by)
  values($1,$2,$3,$4,$5,$6) on conflict(unit_id,session_name,chat_id) do update set paused=excluded.paused,
  owner_id=case when $7='pause' then app_star_inbox_control.owner_id else excluded.owner_id end,updated_by=excluded.updated_by,updated_at=now()`,[unitId,w.session_name,chat,action!=="resume",action==="assume"?userId:null,userId,action]);
 });
 return inboxControlStatus(unitId,chat,userId);
}
export async function manualInboxReply(unitId:string,chat:string,userId:string,requestId:string,raw:unknown){
 const body=parseManualReply(raw);if(!body)return {state:"invalid"};
 const w=await existing(unitId,chat);
 if(!w||w.state!=="ready"||!/^\d{10,15}@c\.us$/.test(chat))return {state:"blocked"};
 const claim=await withTransaction(async c=>{
  await c.query("select pg_advisory_xact_lock(hashtext($1))",[inboxControlLock(unitId,w.session_name,chat)]);
  const prior=await c.query("select state,chat_id,session_name,body,created_by from app_star_manual_replies where unit_id=$1 and request_id=$2",[unitId,requestId]);
  if(prior.rowCount){const p=prior.rows[0];return {state:p.chat_id===chat&&p.session_name===w.session_name&&p.body===body&&p.created_by===userId?p.state:"conflict",claimed:false};}
  const inbound=await c.query<{body:string;has_media:boolean}>(`select body,has_media from app_star_inbox_conversation_messages where unit_id=$1 and session_name=$2 and conversation_id=$3 and direction='inbound' order by message_at,id limit 5001`,[unitId,w.session_name,chat]);
  if(!inbound.rowCount||inbound.rows.length>5000||isManualReplyBlocked(inbound.rows))return {state:"blocked",claimed:false};
  const owner=await c.query("select paused,owner_id from app_star_inbox_control where unit_id=$1 and session_name=$2 and chat_id=$3",[unitId,w.session_name,chat]);
  if(!owner.rows[0]?.paused||owner.rows[0]?.owner_id!==userId)return {state:"assume_required",claimed:false};
  const uncertain=await c.query("select 1 from app_star_manual_replies where unit_id=$1 and session_name=$2 and chat_id=$3 and state in ('attempting','unconfirmed') limit 1",[unitId,w.session_name,chat]);
  if(uncertain.rowCount)return {state:"unconfirmed",claimed:false};
  await c.query("insert into app_star_manual_replies(unit_id,session_name,chat_id,request_id,created_by,body,state) values($1,$2,$3,$4,$5,$6,'attempting')",[unitId,w.session_name,chat,requestId,userId,body]);
  return {state:"attempting",claimed:true};
 });
 if(!claim.claimed)return {state:claim.state};
 let state="unconfirmed";
 try{
 await withTransaction(async c=>{
  await c.query("select pg_advisory_xact_lock(hashtext($1))",[inboxControlLock(unitId,w.session_name,chat)]);
  const control=await c.query("select paused,owner_id from app_star_inbox_control where unit_id=$1 and session_name=$2 and chat_id=$3",[unitId,w.session_name,chat]);
  const inbound=await c.query<{body:string;has_media:boolean}>(`select body,has_media from app_star_inbox_conversation_messages where unit_id=$1 and session_name=$2 and conversation_id=$3 and direction='inbound' order by message_at,id limit 5001`,[unitId,w.session_name,chat]);
  if(!control.rows[0]?.paused||control.rows[0]?.owner_id!==userId||!inbound.rowCount||inbound.rows.length>5000||isManualReplyBlocked(inbound.rows))return;
  const response=await replyToStarPilot(unitId,w.session_name,chat,body);
  if(response.response.ok)state="accepted";
 });
 }catch{}
 await queryDb("update app_star_manual_replies set state=$3,updated_at=now() where unit_id=$1 and request_id=$2 and state='attempting'",[unitId,requestId,state]);
 return {state};
}
