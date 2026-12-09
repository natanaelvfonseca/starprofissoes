import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {canManageFinancialIntegration} from "@/lib/auth-types";
import {financialUnitFromRequest,financialUnitFromBody} from "@/lib/server/financial-auth";
import {isSameOriginMutation} from "@/lib/request-security";
import {isUuid} from "@/lib/server/commercial-schema";
import {readLimitedJson} from "@/lib/server/request-body";
import {caezAgentStatus,startCaezAgent,changeCaezAgent} from "@/lib/server/star-caez-agent";
const headers={"Cache-Control":"private, no-store"};
const error=(message:string,status:number)=>Response.json({error:message},{status,headers});
export const Route=createFileRoute("/api/financeiro/caez-agent")({server:{handlers:{
 GET:async({request})=>{
  const s=await getSessionFromRequest(request);if(!s)return error("Não autenticado.",401);
  if(!canManageFinancialIntegration(s.user.role))return error("Acesso negado.",403);
  const unit=financialUnitFromRequest(s,request),student=new URL(request.url).searchParams.get("student_id");
  if(!unit||!student||!isUuid(student))return error("Unidade ou aluno inválido.",403);
  try{return Response.json(await caezAgentStatus(unit.id,student),{headers});}catch{return error("Não foi possível consultar o agente.",503);}
 },
 POST:async({request})=>{
  const s=await getSessionFromRequest(request);if(!s)return error("Não autenticado.",401);
  if(!canManageFinancialIntegration(s.user.role)||!isSameOriginMutation(request))return error("Acesso negado.",403);
  let b:Record<string,unknown>;try{b=await readLimitedJson(request,4096) as Record<string,unknown>;}catch{return error("Dados inválidos.",400);}
  const unit=financialUnitFromBody(s,b);
  if(!b||typeof b!=="object")return error("Dados inválidos.",400);
  if(!unit||typeof b.student_id!=="string"||!isUuid(b.student_id))return error("Unidade ou aluno inválido.",400);
  if(b.action==="verify"&&b.confirmed!==true)return error("Confirme a identidade do responsável.",400);
  try{
   if(b.action==="start"&&typeof b.phone==="string")return Response.json(await startCaezAgent(unit.id,b.student_id,s.user.id,b.phone),{headers});
   if(b.action==="stop"||b.action==="verify")return Response.json(await changeCaezAgent(unit.id,b.student_id,s.user.id,b.action),{headers});
   return error("Operação inválida.",400);
  }catch(e){return error(e instanceof Error&&/^(IA de cobrança|Conecte|Recebimento|Já existe|Telefone|Aluno|Nenhuma|Sincronize|Conversa|Abordagem|Confira|Aguarde)/.test(e.message)?e.message:"Operação não concluída; confira o atendimento.",409);}
 }
}}});
