import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {getUnitFromRequest,getUnitFromBody} from "@/lib/server/commercial-schema";
import {isSameOriginMutation} from "@/lib/request-security";
import {canAccessSdr} from "@/lib/sdr";
import {canManageSdrControl,sdrControlUpdate} from "@/lib/sdr-control";
import {getSdrControl,saveSdrControl} from "@/lib/server/sdr-control";
import {SdrError} from "@/lib/server/sdr";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>Response.json({error},{status,headers});
const handle=(e:unknown)=>e instanceof SdrError?fail(e.message,e.status):fail("Não foi possível acessar o controle SDR.",500);
export const Route=createFileRoute("/api/sdr/control")({server:{handlers:{
 GET:async({request})=>{
  const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
  if(!canAccessSdr(s.user.role))return fail("Acesso negado.",403);
  const u=getUnitFromRequest(s,request);if(!u)return fail("Unidade indisponível.",403);
  try{return Response.json({...await getSdrControl(u.id),canManage:canManageSdrControl(s.user.role)},{headers})}catch(e){return handle(e)}
 },
 POST:async({request})=>{
  const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
  if(!canManageSdrControl(s.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
  try{
   const raw=await request.text();if(raw.length>5000)return fail("Dados excedem o limite.",413);
   const b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b))return fail("Dados inválidos.",400);
   const {unitId,...payload}=b,u=getUnitFromBody(s,unitId);if(!u)return fail("Unidade indisponível.",403);
   const p=sdrControlUpdate.safeParse(payload);if(!p.success)return fail("Configuração inválida.",400);
   await saveSdrControl(u.id,s.user.id,p.data.revision,p.data.settings);
   return Response.json({...await getSdrControl(u.id),canManage:true},{headers});
  }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
