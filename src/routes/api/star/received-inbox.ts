import {caezAgentInboxStatus,caezAgentInboxContext} from "@/lib/server/star-caez-agent";
import {inboxControlStatus,setInboxControl,manualInboxReply} from "@/lib/server/star-inbox-control";
import {pilotReplyStatus} from "@/lib/server/star-pilot-response";
import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {canViewFinancial,canManageWhatsappConnection} from "@/lib/auth-types";
import {getUnitFromRequest,getUnitFromBody,isUuid} from "@/lib/server/commercial-schema";
import {readLimitedJson} from "@/lib/server/request-body";
import {isSameOriginMutation} from "@/lib/request-security";
import {enableInbox,listReceivedInbox,refreshInboxContact,inboxAvatar,inboxFinancialContext,inboxNegotiationGuidance} from "@/lib/server/star-received-inbox";
const headers={"Cache-Control":"private, no-store"};
const err=(error:string,status:number)=>Response.json({error},{status,headers});
export const Route=createFileRoute("/api/star/received-inbox")({server:{handlers:{
 GET:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return err("Não autenticado.",401);
 if(!canViewFinancial(s.user.role))return err("Acesso negado.",403);
 const unit=getUnitFromRequest(s,request);if(!unit)return err("Unidade não autorizada.",403);
 const chat=new URL(request.url).searchParams.get("chat");if(chat&&!/^\d{5,24}@(c\.us|lid)$/.test(chat))return err("Conversa inválida.",400);
 try{
 const params=new URL(request.url).searchParams;
 if(params.get("avatar")==="1"&&chat){
  const image=await inboxAvatar(unit.id,chat);
  return image?new Response(new Uint8Array(image.avatar),{headers:{"Content-Type":image.avatar_type,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}}):new Response(null,{status:404,headers});
 }
 if(params.get("control")==="1"&&chat){if(!canManageWhatsappConnection(s.user.role))return err("Acesso negado.",403);return Response.json(await inboxControlStatus(unit.id,chat,s.user.id),{headers});}
 if(params.get("pilotReply")==="1"&&chat)return Response.json((await caezAgentInboxStatus(unit.id,chat))??await pilotReplyStatus(unit.id,chat),{headers});
 if(params.get("negotiation")==="1"&&chat){const result=await inboxNegotiationGuidance(unit.id,chat);return result?Response.json(result,{headers}):err("Conversa não encontrada.",404);}
 if(params.get("context")==="1"&&chat)return Response.json((await caezAgentInboxContext(unit.id,chat))??await inboxFinancialContext(unit.id,chat),{headers});
 if(params.get("profile")==="1"&&chat){await refreshInboxContact(unit.id,chat);return Response.json({ok:true},{headers});}
 return Response.json({...await listReceivedInbox(unit.id,chat),canConfigure:canManageWhatsappConnection(s.user.role)},{headers});
 }
 catch{return err("Não foi possível consultar as conversas.",503);}
 },
 POST:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return err("Não autenticado.",401);
 if(!canManageWhatsappConnection(s.user.role)||!isSameOriginMutation(request))return err("Acesso negado.",403);
 let raw:unknown;try{raw=await readLimitedJson(request,16000);}catch{return err("Requisição inválida.",400);}
 if(!raw||typeof raw!=="object")return err("Dados inválidos.",400);
 const b=raw as Record<string,unknown>;const unit=getUnitFromBody(s,b.unitId);
 if(!unit)return err("Unidade não autorizada.",403);
 if(["pause","assume","resume","manual_reply"].includes(String(b.action))){
  if(typeof b.chat!=="string"||!/^\d{5,24}@(c\.us|lid)$/.test(b.chat))return err("Conversa inválida.",400);
  try{
   if(b.action==="manual_reply"){
    if(typeof b.requestId!=="string"||!isUuid(b.requestId))return err("Solicitação inválida.",400);
    return Response.json(await manualInboxReply(unit.id,b.chat,s.user.id,b.requestId,b.body),{headers});
   }
   return Response.json(await setInboxControl(unit.id,b.chat,s.user.id,b.action as "pause"|"assume"|"resume"),{headers});
  }catch{return err("Operação não confirmada; confira o atendimento.",503);}
 }
 if(b.confirmed!==true)return err("Confirme a ativação.",400);
 try{await enableInbox(unit.id);return Response.json({ok:true},{headers});}
 catch{return err("Não foi possível ativar o recebimento; confira o estado da conexão.",503);}
 }
}}});
