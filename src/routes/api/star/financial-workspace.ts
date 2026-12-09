import {saveFinancialLanguage} from "@/lib/server/star-communication";
import {importFinancialChat} from "@/lib/server/star-inbound";
import {getDailyPortfolioStatus} from "@/lib/server/star-daily-portfolio";
import { createFileRoute } from "@tanstack/react-router";
import {isStage} from "@/lib/star-financial-qualification";
import {saveQualification} from "@/lib/server/star-financial-qualification";
import { canViewFinancial,canImportCollections } from "@/lib/auth-types";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromBody,getUnitFromRequest,isUuid } from "@/lib/server/commercial-schema";
import { ensureWorkspace,financialWorkspaceDetail,listFinancialWorkspace,recordManualFinancialEntry } from "@/lib/server/star-financial-workspace";
import { parseManualEntry } from "@/lib/star-financial-workspace";
import { readLimitedJson,RequestBodyTooLarge } from "@/lib/server/request-body";
import { isSameOriginMutation } from "@/lib/request-security";
const headers={"Cache-Control":"no-store"};
const error=(message:string,status:number)=>Response.json({error:message},{status,headers});
export const Route=createFileRoute("/api/star/financial-workspace")({server:{handlers:{
 GET:async({request})=>{
  const session=await getSessionFromRequest(request);
  if(!session)return error("Não autenticado.",401);
  if(!canViewFinancial(session.user.role))return error("Acesso negado.",403);
  const unit=getUnitFromRequest(session,request);
  if(!unit)return error("Unidade não autorizada.",403);
  const titleId=new URL(request.url).searchParams.get("titleId");
  if(titleId!==null&&!isUuid(titleId))return error("Identificação inválida.",400);
  try {
   const data=titleId?await financialWorkspaceDetail(unit.id,titleId):{...await listFinancialWorkspace(unit.id),dailyRun:await getDailyPortfolioStatus(unit.id)};
   return data?Response.json(data,{headers}):error("Registro não encontrado.",404);
  }catch{return error("Não foi possível consultar o atendimento.",500);}
 },
 POST:async({request})=>{
  const session=await getSessionFromRequest(request);
  if(!session)return error("Não autenticado.",401);
  if(!canViewFinancial(session.user.role)||!isSameOriginMutation(request))return error("Acesso negado.",403);
  let raw:unknown;
  try{raw=await readLimitedJson(request,16000);}catch(e){return error("Requisição inválida ou grande demais.",e instanceof RequestBodyTooLarge?413:400);}
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return error("Dados inválidos.",400);
  const body=raw as Record<string,unknown>;
  const unit=getUnitFromBody(session,body.unitId);
  if(!unit)return error("Unidade não autorizada.",403);
  const titleId=typeof body.titleId==="string"?body.titleId:"";
  const requestId=typeof body.requestId==="string"?body.requestId:"";
  if(body.action==="language_preference"){
   if(!isUuid(titleId)||(body.language!=="pt"&&body.language!=="es")||body.confirmed!==true)return error("Confirme o idioma preferido do responsável.",400);
   try{return await saveFinancialLanguage(unit.id,titleId,session.user.id,body.language)?Response.json({ok:true},{headers}):error("Registro não encontrado.",404);}
   catch{return error("Falha ao registrar idioma.",500);}
  }
  if(body.action==="import_chat"){
   if(!isUuid(titleId)||body.confirmed!==true)return error("Confirme a associação do histórico financeiro ao aluno.",400);
   try{return Response.json(await importFinancialChat(unit.id,titleId,session.user.id),{headers});}
   catch{return error("Conversa indisponível ou telefone exige conferência. Nenhuma mensagem enviada.",409);}
  }
  if(body.action==="qualification_stage"){
   const reason=typeof body.reason==="string"?body.reason.trim():"";
   if(!isUuid(titleId)||!isUuid(requestId)||!isStage(body.stage)||reason.length<4||reason.length>1000)return error("Etapa ou justificativa inválida.",400);
   try{await ensureWorkspace();const result=await saveQualification(unit.id,titleId,session.user.id,requestId,body.stage,reason,canImportCollections(session.user.role));return result.ok?Response.json(result,{headers}):error(result.error??"Transição inválida.",409);}catch{return error("Falha ao registrar etapa.",500);}
  }
  const entry=parseManualEntry(body);
  if(!isUuid(titleId)||!isUuid(requestId)||!entry)return error("Registro inválido.",400);
  try{
   const result=await recordManualFinancialEntry(unit.id,session.user.id,titleId,requestId,entry);
   return result.ok?Response.json(result,{status:result.duplicate?200:201,headers}):error("Registro não encontrado ou solicitação conflitante.",409);
  }catch{return error("Não foi possível salvar o registro.",500);}
 }
}}});
