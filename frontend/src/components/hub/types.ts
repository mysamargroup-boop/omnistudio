import { getApiBase } from "@/lib/api";
import { getToken } from "@/lib/session";

export interface Connection { id: string; platform: string; kind: "social" | "cloud" | "messaging"; name: string; status: string }
export interface Media { id: string; name: string; mime: string; size: number }
export interface Post {
  id: string; title: string; text: string; status: string; scheduled_at: string; published_at?: string; error: string | null;
  platforms: string[]; targets: string[]; media_id: string | null;
  options: Record<string, Record<string, string | boolean> | string>;
}
export interface Snippet { id: string; kind: "caption" | "hashtags"; name: string; body: string }

export const fileUrl = (id: string) =>
  `${getApiBase()}/api/social/media/${id}/file?access_token=${encodeURIComponent(getToken() ?? "")}`;

export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

/** Value for <input type="datetime-local"> in the browser's own time zone. */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
