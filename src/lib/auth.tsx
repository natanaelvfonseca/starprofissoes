import * as React from "react";
import { isUnauthenticatedError, loadAuthSession } from "@/lib/auth-request";
import { canManageSystemLock, type AuthSession } from "@/lib/auth-types";

type AuthContextValue = {
  session: AuthSession | null;
  loading: boolean;
  unavailable: boolean;
  refreshSession: () => Promise<AuthSession | null>;
  logout: () => Promise<void>;
  setActiveUnit: (unitId: string) => Promise<void>;
};

const AuthContext = React.createContext<AuthContextValue | null>(null);

async function readJson<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T;

  if (!response.ok) {
    const message =
      typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "Falha na requisição.";
    throw new Error(message);
  }

  return data;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<AuthSession | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [unavailable, setUnavailable] = React.useState(false);

  const refreshSession = React.useCallback(async () => {
    try {
      const nextSession = await loadAuthSession();

      setSession(nextSession);
      setUnavailable(false);
      return nextSession;
    } catch (error) {
      if (isUnauthenticatedError(error)) {
        setSession(null);
        setUnavailable(false);
      } else {
        setUnavailable(true);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Recheck access for existing sessions without refreshing all CRM data or
  // updating the session row on every poll. Never overlap requests.
  const monitoredUnitId=session?.activeUnit?.id??null;
  const monitoredUnitIds=session?.units.map(u=>u.id).join(",")??"";
  const monitoredUserId = !canManageSystemLock(session?.user) ? session?.user.id : undefined;
  React.useEffect(() => {
    if (!monitoredUserId) return;
    const controller = new AbortController();
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const response = await fetch("/api/system-settings", {
          credentials: "same-origin", cache: "no-store", signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) { setSession(null); return; }
        if (!response.ok) return;
        const data = await response.json();
        if (typeof data?.settings?.systemLocked === "boolean" && !controller.signal.aborted) {
          if (("activeUnitId" in data && data.activeUnitId !== monitoredUnitId) ||
              (Array.isArray(data.unitIds) && data.unitIds.join(",") !== monitoredUnitIds)) {
            if (!controller.signal.aborted) await refreshSession();
            return;
          }
          setSession(current => current?.user.id === monitoredUserId
            ? { ...current, systemLocked: data.settings.systemLocked } : current);
        }
      } catch { /* Keep the previous confirmed state; protected APIs enforce the lock. */ }
      finally { busy = false; }
    };
    const timer = window.setInterval(check, 10000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    void check();
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus",check); document.removeEventListener("visibilitychange",check); };
  }, [monitoredUserId,monitoredUnitId,monitoredUnitIds,refreshSession]);

  const logout = React.useCallback(async () => {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    setSession(null);
    window.location.assign("/login");
  }, []);

  const setActiveUnit = React.useCallback(async (unitId: string) => {
    const nextSession = await readJson<AuthSession>(
      await fetch("/api/auth/session", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ activeUnitId: unitId }),
      }),
    );

    setSession(nextSession);
  }, []);

  const value = React.useMemo(
    () => ({ session, loading, unavailable, refreshSession, logout, setActiveUnit }),
    [loading, logout, refreshSession, session, setActiveUnit, unavailable],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = React.useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
}
