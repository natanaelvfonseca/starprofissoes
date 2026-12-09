import {createFileRoute} from "@tanstack/react-router";
import {readLimitedBody,RequestBodyTooLarge} from "@/lib/server/request-body";
import {receiveEvolutionFinancialInbox} from "@/lib/server/star-received-inbox";
export const Route=createFileRoute("/api/webhooks/star-inbox")({server:{handlers:{POST:async({request})=>{
 const token=new URL(request.url).searchParams.get("token");
 if(!token||! /^[a-f0-9]{64}$/.test(token))return new Response(null,{status:401});
 try{const raw=await readLimitedBody(request,512000);return new Response(null,{status:await receiveEvolutionFinancialInbox(raw,token)});}
 catch(e){return new Response(null,{status:e instanceof RequestBodyTooLarge?413:503});}
}}}});
