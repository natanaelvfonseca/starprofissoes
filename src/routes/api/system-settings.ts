import { isSameOriginMutation } from "@/lib/request-security";
import { createFileRoute } from "@tanstack/react-router";
import { canManageSystemLock } from "@/lib/auth-types";
import { getSessionFromRequest, getSystemAccessFromRequest } from "@/lib/server/auth";
import { saveSystemLocked } from "@/lib/server/system-settings";

export const Route = createFileRoute("/api/system-settings")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = await getSystemAccessFromRequest(request);

        if (!session) {
          return Response.json({ ok: false, error: "Não autenticado." }, { status: 401 });
        }

        return Response.json(
          { settings: { systemLocked: session.systemLocked } },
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

        return Response.json(
          { settings: await saveSystemLocked(systemLocked, session.user.id) },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
