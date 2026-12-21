import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { PropsWithChildren } from "react";
import { apiClient } from "../api/client";
import type { ApiSuccessResponse } from "../shared/types/api";
import type { AuthLoginRequest, AuthLogoutResponse, AuthSession } from "../shared/types/auth";
import { authSessionStorage, impersonationStorage } from "../shared/utils/storage";

const accessTokenStorageKey = "kidsrap.access_token";

const syncAccessTokenStorage = (session: AuthSession | null): void => {
  if (session === null) {
    window.localStorage.removeItem(accessTokenStorageKey);
    return;
  }

  window.localStorage.setItem(accessTokenStorageKey, session.access_token);
};

interface AuthContextValue {
  session: AuthSession | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
  /**
   * MED-RBAC-003: serverul a confirmat contul curent (`/auth/me` sau login).
   * Pana atunci, zona de platforma rămâne inchisa, ca un `is_super_admin` scris manual
   * in localStorage sa nu deschida nimic.
   */
  isServerVerified: boolean;
  /** MED-SAAS-001: contul curent poate administra platforma (toate clinicile). */
  isSuperAdmin: boolean;
  /** true cand superadminul lucreaza in spatiul unei clinici. */
  isImpersonating: boolean;
  /** MED-RBAC-005: recitirea sesiunii de la server (ex. dupa ce managerul se leaga de un medic). */
  refreshSession: () => Promise<void>;
  login: (payload: AuthLoginRequest) => Promise<void>;
  logout: () => Promise<void>;
  impersonateClinic: (clinicId: number) => Promise<void>;
  stopImpersonating: () => void;
}

/**
 * MED-RBAC-003: ce este salvat in browser nu are autoritate asupra drepturilor.
 * Sesiunea citita din localStorage este folosita doar pentru token si datele de afisare;
 * `is_super_admin` se ia EXCLUSIV din raspunsul serverului.
 */
const withoutPlatformRights = (value: AuthSession | null): AuthSession | null => {
  if (value === null) {
    return null;
  }

  return {
    ...value,
    user: { ...value.user, is_super_admin: false },
  };
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider = ({ children }: PropsWithChildren): JSX.Element => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isServerVerified, setIsServerVerified] = useState(false);
  const [isImpersonating, setIsImpersonating] = useState(false);

  /** Reciteste contul de la server; singura sursa pentru drepturi. */
  const refreshFromServer = useCallback(async (): Promise<void> => {
    try {
      const response = await apiClient.get<
        ApiSuccessResponse<{ user: AuthSession["user"]; clinic: AuthSession["clinic"] }>
      >("/auth/me");
      const stored = authSessionStorage.read();

      if (stored === null) {
        // Contul a fost deconectat intre timp: nu resuscitam sesiunea.
        return;
      }

      const refreshed: AuthSession = {
        ...stored,
        user: response.data.data.user,
        clinic: response.data.data.clinic,
      };

      authSessionStorage.write(refreshed);
      setSession(refreshed);
      setIsServerVerified(true);
    } catch {
      // Sesiune invalida/indisponibila: drepturile rămân inchise (fail-closed).
      const stored = authSessionStorage.read();

      setSession(stored === null ? null : withoutPlatformRights(stored));
      setIsServerVerified(false);
    }
  }, []);

  useEffect(() => {
    const storedSession = authSessionStorage.read();

    setSession(withoutPlatformRights(storedSession));
    syncAccessTokenStorage(storedSession);
    setIsImpersonating(impersonationStorage.isImpersonating());
    setIsHydrated(true);

    // MED-SAAS-005: drepturile se reimprospateaza din baza de date, nu din tokenul vechi.
    if (storedSession !== null) {
      void refreshFromServer();
      return;
    }

    setIsServerVerified(true);
  }, [refreshFromServer]);

  /**
   * MED-SAAS-013: orice interacțiune a utilizatorului (atingere, tastă, scroll) prelungește
   * sesiunea — delogarea automată apare doar după 30 de zile fără activitate.
   */
  useEffect(() => {
    const atinge = (): void => {
      authSessionStorage.touch();
    };
    const evenimente = ["pointerdown", "keydown", "touchstart", "wheel"] as const;

    for (const eveniment of evenimente) {
      window.addEventListener(eveniment, atinge, { passive: true });
    }

    document.addEventListener("visibilitychange", atinge);

    return () => {
      for (const eveniment of evenimente) {
        window.removeEventListener(eveniment, atinge);
      }

      document.removeEventListener("visibilitychange", atinge);
    };
  }, []);

  const login = async (payload: AuthLoginRequest): Promise<void> => {
    const response = await apiClient.post<ApiSuccessResponse<AuthSession>>("/auth/login", payload);
    const nextSession = response.data.data;

    authSessionStorage.write(nextSession);
    syncAccessTokenStorage(nextSession);
    setSession(nextSession);
    setIsServerVerified(true);
  };

  const logout = async (): Promise<void> => {
    try {
      await apiClient.post<ApiSuccessResponse<AuthLogoutResponse>>("/auth/logout");
    } finally {
      authSessionStorage.clear();
      impersonationStorage.clear();
      syncAccessTokenStorage(null);
      setSession(null);
      setIsServerVerified(false);
      setIsImpersonating(false);
    }
  };

  /** Intra in spatiul unei clinici, pastrand sesiunea de platforma pentru revenire. */
  const impersonateClinic = useCallback(
    async (clinicId: number): Promise<void> => {
      const response = await apiClient.post<ApiSuccessResponse<AuthSession>>(
        `/superadmin/clinics/${clinicId}/impersonate`,
      );
      const nextSession = response.data.data;

      if (session !== null) {
        impersonationStorage.saveReturnSession(session);
      }

      authSessionStorage.write(nextSession);
      syncAccessTokenStorage(nextSession);
      setSession(nextSession);
      setIsServerVerified(true);
      setIsImpersonating(true);
    },
    [session],
  );

  /** Revenire la contul de platforma, fara relogare. */
  const stopImpersonating = useCallback((): void => {
    const homeSession = impersonationStorage.readReturnSession();

    impersonationStorage.clear();
    setIsImpersonating(false);

    if (homeSession !== null) {
      // Drepturile se reiau abia dupa ce serverul le confirma din nou.
      authSessionStorage.write(withoutPlatformRights(homeSession) as AuthSession);
      syncAccessTokenStorage(homeSession);
      setSession(withoutPlatformRights(homeSession));
      setIsServerVerified(false);
      void refreshFromServer();
    }
  }, [refreshFromServer]);

  const value = useMemo<AuthContextValue>(() => {
    return {
      session,
      isAuthenticated: session !== null,
      isHydrated,
      isServerVerified,
      isSuperAdmin: isServerVerified && session?.user.is_super_admin === true,
      isImpersonating,
      refreshSession: refreshFromServer,
      login,
      logout,
      impersonateClinic,
      stopImpersonating,
    };
  }, [impersonateClinic, isHydrated, isImpersonating, isServerVerified, refreshFromServer, session, stopImpersonating]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);

  if (context === undefined) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
};
