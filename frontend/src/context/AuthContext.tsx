"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ApiError, getToken, request, setToken } from "@/lib/session";

export interface StudioUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member" | "creator";
  permissions: string[];
}

interface AuthContextType {
  user: StudioUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  /** "any" = signed in, "admin" = admin only, "studio.*" = any studio permission. */
  can: (permission: string) => boolean;
  login: (email: string, password: string, code?: string) => Promise<void>;
  register: (data: { email: string; name: string; password: string; setup_code: string }) => Promise<string>;
  signOut: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<StudioUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await request<{ user: StudioUser }>("/api/accounts/me");
      setUser(data.user);
    } catch (err) {
      // A restart or network blip must not sign anyone out; drop the session only when the server refuses it.
      if (err instanceof ApiError && (err.status === 401 || err.status === 400)) {
        setToken(null);
        setUser(null);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    // Picks up role changes or suspension made by the admin.
    const timer = setInterval(() => getToken() && refresh(), 60000);
    return () => clearInterval(timer);
  }, [refresh]);

  const login = async (email: string, password: string, code = "") => {
    const data = await request<{ access_token: string; user: StudioUser }>("/api/auth/login", "POST", { email, password, code });
    setToken(data.access_token);
    setUser(data.user);
  };

  const register: AuthContextType["register"] = async (form) => {
    const data = await request<{ message: string; access_token?: string; user?: StudioUser }>(
      "/api/auth/register", "POST", form);
    if (data.access_token && data.user) {
      setToken(data.access_token);
      setUser(data.user);
    }
    return data.message;
  };

  const signOut = () => {
    setToken(null);
    setUser(null);
  };

  const isAdmin = user?.role === "admin";
  const can = (permission: string) => {
    if (!user) return false;
    if (isAdmin || permission === "any") return true;
    if (permission === "studio.*") return user.permissions.some((p) => p.startsWith("studio."));
    return user.permissions.includes(permission);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, isAuthenticated: Boolean(user), isAdmin, can, login, register, signOut, refresh }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
