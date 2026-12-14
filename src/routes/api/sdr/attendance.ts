import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {getUnitFromRequest,getUnitFromBody} from "@/lib/server/commercial-schema";
import {isSameOriginMutation} from "@/lib/request-security";
import {canAccessSdr} from "@/lib/sdr";
import {sdrManualInput} from "@/lib/sdr-manual";
import {mutateSdrManual} from "@/lib/server/sdr-manual";
import {sdrDraftInput} from "@/lib/sdr-attendance";
import {SdrError} from "@/lib/server/sdr";
import {getSdrInbox,getSdrThread,getSdrMetrics} from "@/lib/server/sdr-inbox";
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
 try{
 const params=new URL(request.url).searchParams,mode=params.get("view");
 if(mode==="metrics")return Response.json(await getSdrMetrics(u.id),{headers});
 if(mode==="inbox")return Response.json(await getSdrInbox(u.id,page,params.get("stage")??"",params.get("search")??""),{headers});
 if(mode==="thread"){
  const id=params.get("member")??"",before=params.get("before");
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||before!==null&&(!Number.isFinite(Date.parse(before))||before.length>40))return fail("Conversa inválida.",400);
  return Response.json(await getSdrThread(u.id,id,before),{headers});
 }
 return Response.json(await getSdrAttendance(u.id,page),{headers})
 }catch(e){return handle(e)}
 },
 POST:async({request})=>{
 const s=await getSessionFromRequest(request);if(!s)return fail("Não autenticado.",401);
 if(!canAccessSdr(s.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
 try{const raw=await request.text();if(raw.length>10000)return fail("Dados excedem o limite.",413);
 const b=JSON.parse(raw);if(!b||typeof b!=="object")return fail("Dados inválidos.",400);
 const {unitId,...payload}=b,u=getUnitFromBody(s,unitId);if(!u)return fail("Unidade indisponível.",403);
 if(payload.action==="sendManual"||payload.action==="resolveManual"){const m=sdrManualInput.safeParse(payload);if(!m.success)return fail("Mensagem ou solicitação inválida.",400);return Response.json(await mutateSdrManual(u.id,s.user.id,m.data),{headers})}
 const p=sdrDraftInput.safeParse(payload);if(!p.success)return fail("Dados inválidos.",400);
 return Response.json(await generateSdrDraft({unit:u.id,actor:s.user.id,...p.data}),{headers})
 }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
