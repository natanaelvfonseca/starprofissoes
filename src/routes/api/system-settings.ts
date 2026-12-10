import { isUuid } from "@/lib/server/commercial-schema";
import { isSameOriginMutation } from "@/lib/request-security";
import { createFileRoute } from "@tanstack/react-router";
import { canManageSystemLock } from "@/lib/auth-types";
import { getSessionFromRequest, getSystemAccessFromRequest } from "@/lib/server/auth";
import { saveSystemLocked, getUnitLockSettings, saveUnitLocked } from "@/lib/server/system-settings";

export const Route = createFileRoute("/api/system-settings")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = await getSystemAccessFromRequest(request);

        if (!session) {
          return Response.json({ ok: false, error: "Não autenticado." }, { status: 401 });
        }

        return Response.json(
          { settings: session.owner ? await getUnitLockSettings() : { systemLocked: session.systemLocked }, activeUnitId:session.activeUnitId,unitIds:session.unitIds },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
      PATCH: async ({ request }) => {
        const session = await getSessionFromRequest(request);

        if (!session) {
          return Response.json({ ok: false, error: "Não autenticado." }, { status: 401 });
        }

        if (!canManageSystemLock(session.user) || !isSameOriginMutation(request)) {
          return Response.json({ ok: false, error: "Acesso negado." }, { status: 403 });
        }

        const body = await request.json().catch(() => null);
        if (typeof body?.systemLocked !== "boolean") {
          return Response.json({ ok: false, error: "Informe o estado do bloqueio." }, { status: 400 });
        }
        const systemLocked = body.systemLocked;
        if (body.unitId !== undefined) {
          if (typeof body.unitId !== "string" || !isUuid(body.unitId)) return Response.json({error:"Unidade inválida."},{status:400});
          const settings=await saveUnitLocked(body.unitId,systemLocked,session.user.id);
          return settings?Response.json({settings},{headers:{"Cache-Control":"no-store"}}):Response.json({error:"Unidade indisponível."},{status:404});
        }
        await saveSystemLocked(systemLocked, session.user.id);

        return Response.json(
          { settings: await getUnitLockSettings() },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
