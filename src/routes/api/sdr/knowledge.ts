import { createFileRoute } from "@tanstack/react-router";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromRequest,getUnitFromBody,isUuid } from "@/lib/server/commercial-schema";
import { isSameOriginMutation } from "@/lib/request-security";
import { changeKnowledgeState } from "@/lib/server/sdr-intelligence";
import { canAccessSdr } from "@/lib/sdr";
import { listSdrKnowledge,saveSdrKnowledge,SdrError } from "@/lib/server/sdr";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>Response.json({error},{status,headers});
const clean=(v:unknown,max:number)=>typeof v==="string"?v.trim().slice(0,max):"";
const handle=(e:unknown)=>e instanceof SdrError?fail(e.message,e.status):fail("Falha ao acessar conhecimento.",500);
export const Route=createFileRoute("/api/sdr/knowledge")({server:{handlers:{
 GET:async({request})=>{
  const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
  if(!canAccessSdr(session.user.role))return fail("Acesso negado.",403);
  const unit=getUnitFromRequest(session,request);if(!unit)return fail("Unidade indisponível.",403);
  try{return Response.json({sources:await listSdrKnowledge(unit.id)},{headers})}catch(e){return handle(e)}
 },
 PATCH:async({request})=>{
  const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
  if(!canAccessSdr(session.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
  try{
   const b=await request.json().catch(()=>null),unit=getUnitFromBody(session,b?.unitId);if(!unit)return fail("Unidade indisponível.",403);
   if(typeof b.id!=="string"||!isUuid(b.id)||!["publish","archive"].includes(b.action))return fail("Operação inválida.",400);
   return Response.json(await changeKnowledgeState(unit.id,session.user.id,b.id,b.action),{headers});
  }catch(e){return handle(e)}
 },
 POST:async({request})=>{
  const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
  if(!canAccessSdr(session.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
  try{
   const raw=await request.text();if(raw.length>70000)return fail("Conteúdo excede o limite.",413);
   const b=JSON.parse(raw),unit=getUnitFromBody(session,b?.unitId);if(!unit)return fail("Unidade indisponível.",403);
   const title=clean(b.title,160),content=clean(b.content,20000),category=clean(b.category,30),courseId=clean(b.courseId,36)||null,attendanceId=clean(b.attendanceId,36)||null;
   if(!title||!content||!["institution","course","class","sales","rules"].includes(category)||courseId&&!isUuid(courseId)||attendanceId&&!isUuid(attendanceId))return fail("Informe título, categoria e conteúdo válidos.",400);
   return Response.json(await saveSdrKnowledge({unit:unit.id,actor:session.user.id,title,content,category,courseId,attendanceId}),{headers,status:201});
  }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
