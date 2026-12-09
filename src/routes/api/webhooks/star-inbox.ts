import {createFileRoute} from "@tanstack/react-router";
import {readLimitedBody,RequestBodyTooLarge} from "@/lib/server/request-body";
import {receiveInbox} from "@/lib/server/star-received-inbox";
export const Route=createFileRoute("/api/webhooks/star-inbox")({server:{handlers:{POST:async({request})=>{
 if(!request.headers.get("x-webhook-hmac")||request.headers.get("x-webhook-hmac-algorithm")!=="sha512")return new Response(null,{status:401});
 try{const raw=await readLimitedBody(request,256000);const status=await receiveInbox(raw,request.headers.get("x-webhook-hmac"),request.headers.get("x-webhook-hmac-algorithm"));return new Response(null,{status});}
 catch(e){return new Response(null,{status:e instanceof RequestBodyTooLarge?413:503});}
}}}});
