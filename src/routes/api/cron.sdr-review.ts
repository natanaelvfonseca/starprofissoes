import {createFileRoute} from "@tanstack/react-router";
import {timingSafeEqual} from "node:crypto";
import {reconcileSdrInbound} from "@/lib/server/sdr-channel";
import {runSdrAutonomous} from "@/lib/server/sdr-autonomous";
import {prepareSdrDueJobs} from "@/lib/server/sdr-operations";
export const Route=createFileRoute("/api/cron/sdr-review")({server:{handlers:{POST:async({request})=>{
 const secret=process.env.CRON_SECRET;
 const actual=Buffer.from(request.headers.get("authorization")??"");
 const expected=Buffer.from("Bearer "+(secret??""));
 if(!secret||actual.length!==expected.length||!timingSafeEqual(actual,expected))return Response.json({error:"Não autorizado."},{status:401});
 try{const result=await prepareSdrDueJobs();const inbound=await reconcileSdrInbound().catch(()=>({pending:0,configured:0,failed:1}));const execution=await runSdrAutonomous().catch(()=>({processed:0,sent:0,handoff:0,failed:1}));return Response.json({...result,dispatchEnabled:true,inbound,execution},{headers:{"Cache-Control":"no-store"}})}
 catch{return Response.json({error:"Fila indisponível."},{status:503})}
}}}});
