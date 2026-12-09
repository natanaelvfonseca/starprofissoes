import { createFileRoute } from "@tanstack/react-router";
import { canManageWhatsappConnection, canViewFinancial } from "@/lib/auth-types";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromBody, getUnitFromRequest } from "@/lib/server/commercial-schema";
import { connectionStatus, startConnection, stopConnection } from "@/lib/server/star-evolution";
import { readLimitedJson, RequestBodyTooLarge } from "@/lib/server/request-body";
import { isSameOriginMutation } from "@/lib/request-security";

const noCache = { "Cache-Control":"private, no-store" };

export const Route=createFileRoute("/api/star/whatsapp-connection")({
  server:{handlers:{
    GET:async({request})=>{
      const session=await getSessionFromRequest(request);
      if(!session)return Response.json({error:"Não autenticado."},{status:401,headers:noCache});
      if(!canViewFinancial(session.user.role))
        return Response.json({error:"Acesso negado."},{status:403,headers:noCache});
      const unit=getUnitFromRequest(session,request);
      if(!unit)return Response.json({error:"Unidade não autorizada."},{status:403,headers:noCache});
      try{return Response.json(await connectionStatus(unit.id),{headers:noCache});}
      catch{return Response.json({error:"Falha ao consultar conexão WhatsApp."},{status:503,headers:noCache});}
    },
    POST:async({request})=>{
      const session=await getSessionFromRequest(request);
      if(!session)return Response.json({error:"Não autenticado."},{status:401,headers:noCache});
      if(!canManageWhatsappConnection(session.user.role))
        return Response.json({error:"Somente a direção pode conectar números."},{status:403,headers:noCache});
      if(!isSameOriginMutation(request))return Response.json({error:"Origem não permitida."},{status:403,headers:noCache});
      let body:unknown;
      try { body=await readLimitedJson(request,1500); }
      catch(error){return Response.json({error:"Requisição inválida."},{status:error instanceof RequestBodyTooLarge?413:400,headers:noCache});}
      if(!body || typeof body!=="object" || Array.isArray(body))return Response.json({error:"Requisição inválida."},{status:400,headers:noCache});
      const data=body as {action?:unknown;unitId?:unknown};
      const unit=getUnitFromBody(session,data.unitId);
      if(!unit)return Response.json({error:"Unidade não autorizada."},{status:403,headers:noCache});
      try {
        if(data.action==="start")return Response.json(await startConnection(unit.id,session.user.id),{headers:noCache});
        if(data.action==="stop")return Response.json(await stopConnection(unit.id),{headers:noCache});
        return Response.json({error:"Ação inválida."},{status:400,headers:noCache});
      } catch(e) {
        const msg=e instanceof Error?e.message:"Não foi possível configurar a conexão.";
        return Response.json({error:msg},{status:503,headers:noCache});
      }
    },
  }},
});
