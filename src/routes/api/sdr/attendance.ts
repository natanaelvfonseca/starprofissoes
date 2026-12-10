import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {getUnitFromRequest,getUnitFromBody} from "@/lib/server/commercial-schema";
import {isSameOriginMutation} from "@/lib/request-security";
import {canAccessSdr} from "@/lib/sdr";
import {sdrDraftInput} from "@/lib/sdr-attendance";
import {SdrError} from "@/lib/server/sdr";
import {getSdrAttendance,generateSdrDraft} from "@/lib/server/sdr-attendance";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>Response.json({error},{status,headers});
const handle=(e:unknown)=>e instanceof SdrError?fail(e.message,e.status):fail("Não foi possível concluir a revisão.",500);
export const Route=createFileRoute("/api/sdr/attendance")({server:{handlers:{
 GET:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
 if(!canAccessSdr(s.user.role))return fail("Acesso negado.",403);
 const u=getUnitFromRequest(s,request);if(!u)return fail("Unidade indisponível.",403);
 const page=Number(new URL(request.url).searchParams.get("page")??1);
 if(!Number.isSafeInteger(page)||page<1||page>1000)return fail("Página inválida.",400);
 try{return Response.json(await getSdrAttendance(u.id,page),{headers})}catch(e){return handle(e)}
 },
 POST:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
 if(!canAccessSdr(s.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
 try{const raw=await request.text();if(raw.length>10000)return fail("Dados excedem o limite.",413);
 const b=JSON.parse(raw);if(!b||typeof b!=="object")return fail("Dados inválidos.",400);
 const {unitId,...payload}=b,u=getUnitFromBody(s,unitId);if(!u)return fail("Unidade indisponível.",403);
 const p=sdrDraftInput.safeParse(payload);if(!p.success)return fail("Dados inválidos.",400);
 return Response.json(await generateSdrDraft({unit:u.id,actor:s.user.id,...p.data}),{headers})
 }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
