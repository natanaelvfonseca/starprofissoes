import { createFileRoute } from "@tanstack/react-router";
import { getSystemSettings } from "@/lib/server/system-settings";

export const Route = createFileRoute("/api/auth/access-status")({
  server: {
    handlers: {
      GET: async () => {
        const headers = { "Cache-Control": "no-store, max-age=0" };
        try {
          const { systemLocked } = await getSystemSettings();
          return Response.json({ systemLocked }, { headers });
        } catch {
          return Response.json({ error: "Não foi possível consultar o acesso." }, { status: 503, headers });
        }
      },
    },
  },
});
