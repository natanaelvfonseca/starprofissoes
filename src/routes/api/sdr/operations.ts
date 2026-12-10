import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {getUnitFromRequest,getUnitFromBody,isUuid} from "@/lib/server/commercial-schema";
import {isSameOriginMutation} from "@/lib/request-security";
import {canAccessSdr} from "@/lib/sdr";
import {sdrOperationInput} from "@/lib/sdr-operations";
import {SdrError} from "@/lib/server/sdr";
import {getSdrOperations,mutateSdrOperations} from "@/lib/server/sdr-operations";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>Response.json({error},{status,headers});
const handle=(e:unknown)=>e instanceof SdrError?fail(e.message,e.status):fail("Falha na operação SDR.",500);
export const Route=createFileRoute("/api/sdr/operations")({server:{handlers:{
 GET:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
 if(!canAccessSdr(s.user.role))return fail("Acesso negado.",403);
 const u=getUnitFromRequest(s,request);if(!u)return fail("Unidade indisponível.",403);
 const params=new URL(request.url).searchParams,id=params.get("campaignId"),page=Number(params.get("page")??1);
 if(id&&!isUuid(id)||!Number.isSafeInteger(page)||page<1||page>1000)return fail("Filtro inválido.",400);
 try{return Response.json(await getSdrOperations(u.id,id,page),{headers})}catch(e){return handle(e)}
 },
 POST:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
 if(!canAccessSdr(s.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
 try{
 const raw=await request.text();if(raw.length>10000)return fail("Dados excedem o limite.",413);
 const b=JSON.parse(raw);if(!b||typeof b!=="object")return fail("Dados inválidos.",400);
 const {unitId,...op}=b,u=getUnitFromBody(s,unitId);if(!u)return fail("Unidade indisponível.",403);
 const parsed=sdrOperationInput.safeParse(op);if(!parsed.success)return fail("Dados da operação inválidos.",400);
 return Response.json(await mutateSdrOperations(u.id,s.user.id,parsed.data),{headers});
 }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
