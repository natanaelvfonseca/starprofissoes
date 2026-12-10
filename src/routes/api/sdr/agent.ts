import {createFileRoute} from "@tanstack/react-router";
import {getSessionFromRequest} from "@/lib/server/auth";
import {getUnitFromRequest,getUnitFromBody,isUuid} from "@/lib/server/commercial-schema";
import {isSameOriginMutation} from "@/lib/request-security";
import {canAccessSdr} from "@/lib/sdr";
import {sdrAgentInput} from "@/lib/sdr-intelligence";
import {SdrError} from "@/lib/server/sdr";
import {getSdrAgent,saveSdrAgent,publishSdrAgent,createSdrSimulation,readSdrSimulation,runSdrSimulationTurn} from "@/lib/server/sdr-intelligence";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>Response.json({error},{status,headers});
const handle=(e:unknown)=>e instanceof SdrError?fail(e.message,e.status):fail("Falha na operação da IA.",500);
const valid=(v:unknown):v is string=>typeof v==="string"&&isUuid(v);
export const Route=createFileRoute("/api/sdr/agent")({server:{handlers:{
 GET:async({request})=>{
 const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
 if(!canAccessSdr(session.user.role))return fail("Acesso negado.",403);
 const unit=getUnitFromRequest(session,request);if(!unit)return fail("Unidade indisponível.",403);
 try{const id=new URL(request.url).searchParams.get("simulationId");if(id&&!valid(id))return fail("Simulação inválida.",400);
 return Response.json(id?await readSdrSimulation(unit.id,session.user.id,id):await getSdrAgent(unit.id,session.user.id),{headers})}catch(e){return handle(e)}
 },
 POST:async({request})=>{
 const session=await getSessionFromRequest(request);if(!session)return fail("Não autenticado.",401);
 if(!canAccessSdr(session.user.role)||!isSameOriginMutation(request))return fail("Acesso negado.",403);
 try{const raw=await request.text();if(raw.length>40000)return fail("Dados excedem o limite.",413);
 const b=JSON.parse(raw),unit=getUnitFromBody(session,b?.unitId);if(!unit)return fail("Unidade indisponível.",403);
 let result:unknown;
 if(b.action==="save"){const p=sdrAgentInput.safeParse(b.config);if(!p.success)return fail("Configuração inválida.",400);result=await saveSdrAgent(unit.id,session.user.id,p.data)}
 else if(b.action==="publish"&&valid(b.id))result=await publishSdrAgent(unit.id,b.id);
 else if(b.action==="start"&&valid(b.attendanceId))result=await createSdrSimulation(unit.id,session.user.id,b.attendanceId);
 else if(b.action==="turn"&&valid(b.id)&&valid(b.requestId)&&typeof b.message==="string"&&b.message.trim().length>0&&b.message.length<=1500)result=await runSdrSimulationTurn({unit:unit.id,actor:session.user.id,id:b.id,requestId:b.requestId,message:b.message});
 else return fail("Operação inválida.",400);
 return Response.json(result,{headers});
 }catch(e){return e instanceof SyntaxError?fail("Dados inválidos.",400):handle(e)}
 }
}}});
