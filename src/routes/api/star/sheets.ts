import { createFileRoute } from "@tanstack/react-router";
import { canViewFinancial } from "@/lib/auth-types";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromRequest, getUnitFromBody } from "@/lib/server/commercial-schema";
import { getSheetSettings, saveSheetSettings, syncSheet } from "@/lib/server/star-sheets";
import { readLimitedJson, RequestBodyTooLarge } from "@/lib/server/request-body";
import { isSameOriginMutation } from "@/lib/request-security";

const canConfigure = (role: string) => role === "DEV" || role === "CEO";
export const Route = createFileRoute("/api/star/sheets")({
  server: { handlers: {
    GET: async ({request}) => {
      const session = await getSessionFromRequest(request);
      if (!session) return Response.json({error:"Não autenticado."},{status:401});
      if (!canViewFinancial(session.user.role)) return Response.json({error:"Acesso negado."},{status:403});
      const unit = getUnitFromRequest(session,request);
      if (!unit) return Response.json({error:"Unidade indisponível."},{status:403});
      try {
        return Response.json(await getSheetSettings(unit.id),{headers:{"Cache-Control":"no-store"}});
      } catch { return Response.json({error:"Não foi possível consultar a integração."},{status:500}); }
    },
    POST: async ({request}) => {
      const session = await getSessionFromRequest(request);
      if (!session) return Response.json({error:"Não autenticado."},{status:401});
      if (!canConfigure(session.user.role)) return Response.json({error:"Somente direção pode configurar integrações."},{status:403});
      if (!isSameOriginMutation(request)) return Response.json({error:"Origem não permitida."},{status:403});
      let raw:unknown;
      try{raw=await readLimitedJson(request,10_000);}
      catch(e){return Response.json({error:"Requisição inválida."},{status:e instanceof RequestBodyTooLarge?413:400});}
      const body=raw && typeof raw==="object" && !Array.isArray(raw) ? raw as Record<string,unknown> : null;
      const unit = getUnitFromBody(session,body?.unitId);
      if (!unit) return Response.json({error:"Unidade indisponível."},{status:403});
      try {
        if (body?.action === "configure") {
          if (typeof body.sheetUrl !== "string" || typeof body.range !== "string")
            return Response.json({error:"Informe link e intervalo."},{status:400});
          const result = await saveSheetSettings(unit.id,session.user.id,body.sheetUrl,body.range);
          return Response.json({ok:true,settings:result},{headers:{"Cache-Control":"no-store"}});
        }
        if (body?.action === "sync") {
          const result = await syncSheet(unit.id,session.user.id);
          return Response.json({ok:true,result},{headers:{"Cache-Control":"no-store"}});
        }
        return Response.json({error:"Ação inválida."},{status:400});
      } catch (error) {
        const message=error instanceof Error?error.message:"Erro na integração.";
        return Response.json({error:message},{status:400});
      }
    }
  }}
});
