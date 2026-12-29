"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiError, type UserProfile } from "@/lib/api";

export function useAuth() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const token =
      typeof window !== "undefined"
        ? window.localStorage.getItem("findit_access_token")
        : null;
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const profile = await apiFetch<UserProfile>("/auth/me");
      setUser(profile);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && typeof window !== "undefined") {
        window.localStorage.removeItem("findit_access_token");
        window.localStorage.removeItem("findit_refresh_token");
      }
      setUser(null);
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
