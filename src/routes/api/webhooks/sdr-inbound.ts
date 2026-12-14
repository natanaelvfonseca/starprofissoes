import {createFileRoute} from "@tanstack/react-router";
import {readLimitedJson,RequestBodyTooLarge} from "@/lib/server/request-body";
import {receiveSdrInbound} from "@/lib/server/sdr-inbound";
export const Route=createFileRoute("/api/webhooks/sdr-inbound")({server:{handlers:{POST:async({request})=>{
 const token=new URL(request.url).searchParams.get("token");
 if(!token||! /^[a-f0-9]{64}$/.test(token))return new Response(null,{status:401});
 try{
  const payload=await readLimitedJson(request,512000);
  if(!payload)return new Response(null,{status:400});
  return new Response(null,{status:await receiveSdrInbound(payload,token)});
 }catch(e){return new Response(null,{status:e instanceof RequestBodyTooLarge?413:503})}
}}}});
