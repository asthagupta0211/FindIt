"use client";

import { useCallback, useEffect, useState } from "react";
import {
  apiFetch,
  ApiError,
  getCachedData,
  invalidateCachedData,
  setCachedData,
  type UserProfile,
} from "@/lib/api";

interface CachedAuthEnvelope {
  tokenSuffix: string;
  user: UserProfile;
}

export function useAuth() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const token =
      typeof window !== "undefined"
        ? window.localStorage.getItem("findit_access_token")
        : null;
    if (!token) {
      invalidateCachedData(["me"]);
      setUser(null);
      setLoading(false);
      return;
    }

    const tokenSuffix = token.slice(-16);
    const cached = getCachedData<CachedAuthEnvelope>("me");
    if (cached && cached.tokenSuffix === tokenSuffix) {
      setUser(cached.user);
      setLoading(false);
    }

    try {
      const profile = await apiFetch<UserProfile>("/auth/me");
      setUser(profile);
      setCachedData<CachedAuthEnvelope>("me", { tokenSuffix, user: profile });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && typeof window !== "undefined") {
        window.localStorage.removeItem("findit_access_token");
        window.localStorage.removeItem("findit_refresh_token");
        invalidateCachedData(["me"]);
        setUser(null);
      } else if (!cached) {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
    const handleAuthChange = () => {
      refreshUser();
    };
    window.addEventListener("findit-auth-changed", handleAuthChange);
    window.addEventListener("storage", handleAuthChange);
    return () => {
      window.removeEventListener("findit-auth-changed", handleAuthChange);
      window.removeEventListener("storage", handleAuthChange);
    };
  }, [refreshUser]);

  const logout = useCallback(() => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("findit_access_token");
      window.localStorage.removeItem("findit_refresh_token");
      try {
        window.sessionStorage.clear();
      } catch {
        // ignore
      }
      window.dispatchEvent(new Event("findit-auth-changed"));
    }
    setUser(null);
  }, []);

  return { user, loading, refreshUser, logout };
}
