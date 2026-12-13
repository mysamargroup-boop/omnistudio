import { getApiBase } from "@/lib/api";

export const TOKEN_KEY = "omnistudio_backend_jwt";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  // Clear leftovers from the old passcode / Supabase login.
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem("omnistudio_pin_session");
  localStorage.removeItem("omnistudio_pin_session");
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** JSON (or FormData) request against the backend with the signed-in user's token. */
export async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getToken();
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const response = await fetch(`${getApiBase()}${path}`, {
    method,
    credentials: "include",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? (isForm ? (body as FormData) : JSON.stringify(body)) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.detail;
    const message = Array.isArray(detail)
      ? detail.map((d: { loc?: string[]; msg: string }) => `${d.loc?.slice(-1)[0] ?? ""}: ${d.msg}`).join(", ")
      : detail || data?.error || response.statusText;
    throw new ApiError(message, response.status);
  }
  return data as T;
}
