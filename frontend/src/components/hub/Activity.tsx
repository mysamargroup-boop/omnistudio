"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DatabaseBackup, KeyRound, LogIn, Plug, ShieldAlert, Terminal, UserRound } from "lucide-react";
import { request } from "@/lib/session";
import { Card, Notice, Select, useAction } from "@/components/hub/ui";
import { cn } from "@/lib/utils";

interface Event { actor: string; action: string; target: string; created_at: string; target_email: string | null; target_name: string | null }

const SENTENCES: Record<string, string> = {
  "admin.bootstrap": "Created the first admin account",
  "user.requested": "Asked for an account",
  "user.requested.google": "Asked for an account with Google",
  "user.active": "Approved",
  "user.rejected": "Rejected",
  "user.suspended": "Suspended",
  "user.permissions": "Changed permissions of",
  "user.code_resent": "Sent a new activation code to",
  "user.password_reset": "Reset the password of",
  "user.deleted": "Deleted a user",
  "integration.saved": "Saved settings for",
  "integration.removed": "Removed settings for",
  "password.changed": "Changed their password",
  "password.requested": "Forgot password, needs a reset for",
  "password.reset_by_email": "Reset their password by email",
  "login.failed": "Wrong password for",
  "login.google": "Signed in with Google",
  "backup.created": "Created a backup",
  "higgsfield.login": "Signed Higgsfield in",
  "higgsfield.logout": "Signed Higgsfield out",
};

const GROUPS: [string, string][] = [["all", "Everything"], ["user", "Accounts"], ["password", "Passwords"], ["login", "Sign-ins"],
  ["integration", "Integrations"], ["backup", "Backups"], ["higgsfield", "Higgsfield"]];

function look(action: string) {
  if (action === "login.failed") return { Icon: ShieldAlert, tone: "bg-rose-500/10 text-rose-600" };
  if (action.startsWith("login")) return { Icon: LogIn, tone: "bg-sky-500/10 text-sky-600" };
  if (action.startsWith("password")) return { Icon: KeyRound, tone: "bg-amber-500/15 text-amber-700" };
  if (action.startsWith("integration")) return { Icon: Plug, tone: "bg-violet-500/10 text-violet-600" };
  if (action.startsWith("backup")) return { Icon: DatabaseBackup, tone: "bg-cyan-500/10 text-cyan-700" };
  if (action.startsWith("higgsfield")) return { Icon: Terminal, tone: "bg-zinc-500/10 text-zinc-600" };
  return { Icon: UserRound, tone: "bg-emerald-500/10 text-emerald-700" };
}

function sentence(event: Event) {
  if (event.action.startsWith("user.role.")) return `Made ${event.action.slice(10)}:`;
  if (event.action.startsWith("user.created.")) return `Created a ${event.action.slice(13)} account for`;
  return SENTENCES[event.action] ?? event.action.replace(/[._]/g, " ");
}

// the database stores UTC without a zone
const when = (value: string) => new Date(`${value.replace(" ", "T")}Z`);

export default function Activity() {
  const [events, setEvents] = useState<Event[]>([]);
  const [group, setGroup] = useState("all");
  const { message, run } = useAction();
  const load = useCallback(async () => setEvents((await request<{ events: Event[] }>("/api/admin/audit")).events), []);
  useEffect(() => { run(load); }, [run, load]);

  const shown = events.filter((e) => group === "all" || e.action.startsWith(group));
  const days = new Map<string, Event[]>();
  for (const event of shown) {
    const day = when(event.created_at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    days.set(day, [...(days.get(day) ?? []), event]);
  }

  return (
    <Card title="Recent activity" hint="The last 300 actions, in your local time.">
      <Notice message={message} />
      <Select aria-label="Show" className="!w-auto" value={group} onChange={(e) => setGroup(e.target.value)}>
        {GROUPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
      {shown.length === 0 && <p className="text-xs text-zinc-500">Nothing to show yet.</p>}
      {[...days].map(([day, list]) => (
        <div key={day} className="space-y-1">
          <h3 className="pt-2 text-xs font-bold text-zinc-500">{day}</h3>
          <ul className="divide-y divide-zinc-100 dark:divide-white/5">
            {list.map((event, index) => {
              const { Icon, tone } = look(event.action);
              const actor = event.actor === "anonymous" ? "Someone not signed in" : event.actor === "email-link" ? "Admin (email link)" : event.actor;
              const target = event.target_email ?? (event.target.startsWith("usr_") ? "(deleted account)" : event.target);
              return (
                <li key={index} className="flex items-center gap-3 py-2.5">
                  <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", tone)}><Icon className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-zinc-900 dark:text-white">
                      {sentence(event)} {target && target !== event.actor && <b className="break-all">{target}</b>}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500">{actor}</p>
                  </div>
                  <time className="shrink-0 text-[11px] text-zinc-500">
                    {when(event.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  </time>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </Card>
  );
}
