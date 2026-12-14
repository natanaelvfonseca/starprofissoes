import { createFileRoute } from "@tanstack/react-router";
import { getSessionFromRequest } from "@/lib/server/auth";
import { canAccessSdr } from "@/lib/sdr";
import { getUnitFromRequest } from "@/lib/server/commercial-schema";
import { connectionQr } from "@/lib/server/sdr-channel";

export const Route=createFileRoute("/api/sdr/whatsapp-qr")({
  server:{handlers:{
    GET:async({request})=>{
      if(request.headers.get("sec-fetch-site")==="cross-site")return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
      const session=await getSessionFromRequest(request);
      if(!session)return new Response(null,{status:401,headers:{"Cache-Control":"no-store"}});
      if(!canAccessSdr(session.user.role))return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
      const unit=getUnitFromRequest(session,request);
      if(!unit)return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
      try {
        const qr=await connectionQr(unit.id);
        if(!qr)return new Response(null,{status:409,headers:{"Cache-Control":"no-store"}});
        return new Response(qr.bytes,{status:200,headers:{
          "Content-Type":qr.type,"Cache-Control":"private, no-store, max-age=0",
          "X-Content-Type-Options":"nosniff",
          "Content-Security-Policy":"default-src 'none'; sandbox",
        }});
      }catch{return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});}
    },
  }},
});
