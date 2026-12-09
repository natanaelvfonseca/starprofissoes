import {createFileRoute} from "@tanstack/react-router";
import {canViewFinancial,canImportCollections} from "@/lib/auth-types";
import {getSessionFromRequest} from "@/lib/server/auth";
import {getUnitFromBody,getUnitFromRequest,isUuid} from "@/lib/server/commercial-schema";
import {employeePolicy,saveEmployeePolicy,employeeHistory,runEmployee} from "@/lib/server/star-financial-employee";
import {parseEmployeePolicy,parseEmployeeRequest} from "@/lib/star-financial-employee";
import {readLimitedJson,RequestBodyTooLarge} from "@/lib/server/request-body";
import {isSameOriginMutation} from "@/lib/request-security";
const headers={"Cache-Control":"no-store"};
const err=(error:string,status:number)=>Response.json({error},{status,headers});
export const Route=createFileRoute("/api/star/financial-employee")({server:{handlers:{
 GET:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return err("Não autenticado.",401);
 if(!canViewFinancial(s.user.role))return err("Acesso negado.",403);
 const unit=getUnitFromRequest(s,request);if(!unit)return err("Unidade não autorizada.",403);
 const titleId=new URL(request.url).searchParams.get("titleId");
 if(titleId!==null&&!isUuid(titleId))return err("Registro inválido.",400);
 try{const policy=await employeePolicy(unit.id);const history=titleId?await employeeHistory(unit.id,titleId):[];
 if(history===null)return err("Registro não encontrado.",404);
 return Response.json({...policy,history,canConfigure:canImportCollections(s.user.role)},{headers});}
 catch{return err("Falha ao consultar funcionário.",500);}
 },
 POST:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return err("Não autenticado.",401);
 if(!canViewFinancial(s.user.role)||!isSameOriginMutation(request))return err("Acesso negado.",403);
 let raw:unknown;try{raw=await readLimitedJson(request,8000);}catch(e){return err("Requisição inválida.",e instanceof RequestBodyTooLarge?413:400);}
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return err("Dados inválidos.",400);
 const b=raw as Record<string,unknown>;const unit=getUnitFromBody(s,b.unitId);if(!unit)return err("Unidade não autorizada.",403);
 try{
 if(b.action==="policy"){
 if(!canImportCollections(s.user.role))return err("Somente direção configura condições.",403);
 const policy=parseEmployeePolicy(b.policy);if(!policy)return err("Política inválida.",400);
 return Response.json(await saveEmployeePolicy(unit.id,s.user.id,policy),{headers});
 }
 if(b.action!=="run")return err("Ação inválida.",400);
 const titleId=typeof b.titleId==="string"?b.titleId:"",requestId=typeof b.requestId==="string"?b.requestId:"";
 const input=parseEmployeeRequest(b.input);
 if(!isUuid(titleId)||!isUuid(requestId)||!input)return err("Dados inválidos.",400);
 const result=await runEmployee(unit.id,s.user.id,titleId,requestId,input);
 return result?Response.json(result,{headers}):err("Registro não encontrado ou solicitação conflitante.",409);
 }catch{return err("Falha ao executar funcionário.",500);}
 }
}}});
