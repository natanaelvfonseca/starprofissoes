import { createFileRoute } from "@tanstack/react-router";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromBody,getUnitFromRequest,isUuid } from "@/lib/server/commercial-schema";
import { isSameOriginMutation } from "@/lib/request-security";
import { canAccessSdr,SDR_GOALS,SDR_MAX_ROWS,SDR_MAX_FILE_BYTES,SDR_STATES,type SdrGoal } from "@/lib/sdr";
import { importSdrList,sdrListContacts,sdrOverview,SdrError } from "@/lib/server/sdr";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>Response.json({error},{status,headers});
const clean=(v:unknown,max:number)=>typeof v==="string"?v.trim().slice(0,max):"";
const handle=(e:unknown)=>e instanceof SdrError?fail(e.message,e.status):fail("Não foi possível concluir a operação SDR.",500);
export const Route=createFileRoute("/api/sdr/lists")({server:{handlers:{
 GET:async({request})=>{
  const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
  if(!canAccessSdr(session.user.role))return fail("Acesso negado.",403);
  const unit=getUnitFromRequest(session,request);if(!unit)return fail("Unidade indisponível.",403);
  try{
   const params=new URL(request.url).searchParams,list=params.get("listId");
   if(list){const page=Number(params.get("page")??1),state=params.get("state");if(!isUuid(list)||!Number.isSafeInteger(page)||page<1||page>1000||state&&!SDR_STATES.some(s=>s===state))return fail("Filtro inválido.",400);
    return Response.json(await sdrListContacts(unit.id,list,page,state),{headers})}
   return Response.json(await sdrOverview(unit.id),{headers});
  }catch(e){return handle(e)}
 },
 POST:async({request})=>{
  const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
  if(!canAccessSdr(session.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
  try{
   const text=await request.text();if(text.length>SDR_MAX_FILE_BYTES)return fail("Arquivo excede o limite.",413);
   const b=JSON.parse(text);const unit=getUnitFromBody(session,b?.unitId);if(!unit)return fail("Unidade indisponível.",403);
   const name=clean(b.name,160),source=clean(b.source,500),attendanceId=clean(b.attendanceId,36),requestId=clean(b.requestId,36);
   if(!name||!source||!isUuid(attendanceId)||!isUuid(requestId)||!SDR_GOALS.includes(b.goal)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>SDR_MAX_ROWS)return fail("Informe lista, origem, objetivo, turma e até 2.000 contatos.",400);
   const rows=b.rows.map((r:Record<string,unknown>|null)=>({fullName:clean(r?.fullName,250),phone:clean(r?.phone,80),observations:clean(r?.observations,2000)}));
   return Response.json(await importSdrList({unit:unit.id,actor:session.user.id,name,source,attendanceId,requestId,goal:b.goal as SdrGoal,rows}),{headers,status:201});
  }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
