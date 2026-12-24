"use client";

import SocialIcon from "@/components/social/SocialIcons";

import React, { useCallback, useEffect, useState } from "react";
import { UserPlus, Check } from "lucide-react";
import { StudioUser, useAuth } from "@/context/AuthContext";
import { request } from "@/lib/session";
import { Button, Card, Notice, PasswordInput, Select, inputClass, useAction } from "@/components/hub/ui";
import { cn } from "@/lib/utils";

type AdminUser = StudioUser & { status: string; primary: boolean; needs_code: boolean; google: boolean };

const STATUS_STYLE: Record<string, string> = {
  active: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  suspended: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  rejected: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
};

function Badge({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold capitalize bg-zinc-500/10 text-zinc-600 dark:text-zinc-400", className)}>
      {children}
    </span>
  );
}

const newPassword = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(14)), (n) => "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"[n % 55]).join("");

export default function AdminUsers() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<Record<string, string[]>>({});
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: "", email: "", password: "", role: "member" });
  const { message, setMessage, busy, run } = useAction();

  const load = useCallback(async () => {
    const data = await request<{ users: AdminUser[]; roles: Record<string, string[]>; permissions: Record<string, string> }>("/api/admin/users");
    setUsers(data.users);
    setRoles(data.roles);
    setPermissions(data.permissions);
  }, []);
  useEffect(() => { run(load); }, [run, load]);

  const showCode = (email: string, code: string) =>
    setMessage({ text: `The email could not be sent (set up Email in Integrations). Give ${email} this activation code:\n${code}` });

  const update = (id: string, body: unknown, success = "Saved.") => {
    let code: string | null = null;
    let email = "";
    return run(async () => {
      const data = await request<{ activation_code: string | null; user: { email: string } }>(`/api/admin/users/${id}`, "PATCH", body);
      code = data.activation_code;
      email = data.user.email;
      await load();
    }, success).then(() => code && showCode(email, code));
  };

  const addUser = (e: React.FormEvent) => {
    e.preventDefault();
    let note = "";
    run(async () => {
      const data = await request<{ emailed: boolean }>("/api/admin/users", "POST", draft);
      note = `Account created for ${draft.email}. ${data.emailed ? "They were emailed the sign-in link." : ""}\nPassword to give them: ${draft.password}`;
      setDraft({ name: "", email: "", password: "", role: "member" });
      setAdding(false);
      await load();
    }).then((ok) => ok && setMessage({ text: note }));
  };

  const visibleUsers = users.filter((user) => (!filter || user.status === filter) &&
    [user.name, user.email, user.role].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const roleOptions = Object.keys(roles).map((r) => <option key={r} value={r}>{r}</option>);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-500">
          {users.length} account{users.length === 1 ? "" : "s"} · {users.filter((u) => u.status === "pending").length} waiting for approval ·{" "}
          {users.filter((u) => u.role === "admin").length} admin{users.filter((u) => u.role === "admin").length === 1 ? "" : "s"}
        </p>
        <Button variant="primary" onClick={() => setAdding(!adding)}>
          <UserPlus className="inline h-4 w-4 mr-1.5 -mt-0.5" />Add user or admin
        </Button>
      </div>
      <Notice message={message} />

      {adding && (
        <Card title="New account" hint="Created already approved. Choose role admin to add another admin.">
          <form onSubmit={addUser} className="grid gap-2 sm:grid-cols-2">
            <input aria-label="Name" className={inputClass} placeholder="Name" required maxLength={80} value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <input aria-label="Email" className={inputClass} type="email" placeholder="Email" required value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
            <div className="flex gap-2">
              <PasswordInput aria-label="Password" placeholder="Password (10+ characters)" required minLength={10} autoComplete="new-password"
                value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
              <Button className="whitespace-nowrap" onClick={() => setDraft({ ...draft, password: newPassword() })}>Generate</Button>
            </div>
            <Select aria-label="Role" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>{roleOptions}</Select>
            <div className="sm:col-span-2"><Button type="submit" variant="primary" disabled={busy}>Create account</Button></div>
          </form>
        </Card>
      )}

      <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
        <input className={inputClass} type="search" value={search} aria-label="Find a user" placeholder="Search name, email or role" onChange={(e) => setSearch(e.target.value)} />
        <Select className={inputClass} value={filter} aria-label="Filter user status" onChange={(e) => setFilter(e.target.value)}>
          <option value="">All accounts</option>
          {Object.keys(STATUS_STYLE).map((key) => <option key={key} value={key}>{key[0].toUpperCase() + key.slice(1)}</option>)}
        </Select>
      </div>
      {!busy && !visibleUsers.length && <p className="text-sm">No matching accounts.</p>}
      {visibleUsers.map((u) => {
        const locked = u.id === me?.id || u.primary;
        return (
          <section key={u.id} className="rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.02] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-base font-extrabold text-white">
                {(u.name || u.email).slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
                  {u.name}{u.id === me?.id ? " (you)" : ""}
                  <Badge className={STATUS_STYLE[u.status]}>{u.status}</Badge>
                  <Badge>{u.role}</Badge>
                  {u.primary && <Badge>first admin</Badge>}
                  {u.google && <Badge className="inline-flex items-center gap-1"><SocialIcon platform="google" size={14} showBg={false} className="shrink-0"/>Google</Badge>}
                </h2>
                <p className="truncate text-xs text-zinc-500">{u.email}{u.needs_code ? " · has not used the activation code yet" : ""}</p>
              </div>
              {!locked && (
                <div className="flex flex-wrap items-center gap-2">
                  {u.status === "pending" ? (
                    <>
                      <Button variant="primary" disabled={busy} onClick={() => update(u.id, { status: "active" }, "Approved.")}>Approve</Button>
                      <Button variant="danger" disabled={busy} onClick={() => update(u.id, { status: "rejected" }, "Rejected.")}>Reject</Button>
                    </>
                  ) : (
                    <Button disabled={busy} onClick={() => update(u.id, { status: u.status === "active" ? "suspended" : "active" })}>
                      {u.status === "active" ? "Suspend" : "Activate"}
                    </Button>
                  )}
                  {u.needs_code && u.status === "active" && (
                    <Button disabled={busy} onClick={() => {
                      let code: string | null = null;
                      run(async () => {
                        code = (await request<{ activation_code: string | null }>(`/api/admin/users/${u.id}/resend-code`, "POST")).activation_code;
                      }, "New code emailed.").then(() => code && showCode(u.email, code));
                    }}>New code</Button>
                  )}
                  <Select aria-label={`Role of ${u.name}`} className="!w-auto" value={u.role} disabled={busy}
                    onChange={(e) => (e.target.value !== "admin" || window.confirm(`Make ${u.email} an admin? They get full control, including API keys.`))
                      && update(u.id, { role: e.target.value }, "Role changed; permissions reset to that role.")}>
                    {roleOptions}
                  </Select>
                  <Button onClick={() => window.confirm(`Reset the password of ${u.email}?`) && (() => {
                    let temporary = "";
                    run(async () => {
                      temporary = (await request<{ temporary_password: string }>(`/api/admin/users/${u.id}/reset-password`, "POST")).temporary_password;
                    }).then((ok) => ok && setMessage({ text: `Temporary password for ${u.email} (shown once):\n${temporary}` }));
                  })()}>Reset password</Button>
                  <Button variant="danger" onClick={() => window.confirm(`Delete ${u.email} with their connections, files and posts? This cannot be undone.`)
                    && run(async () => { await request(`/api/admin/users/${u.id}`, "DELETE"); await load(); }, "Deleted.")}>Delete</Button>
                </div>
              )}
            </div>

            {u.role === "admin" ? (
              <p className="text-xs text-zinc-500">Admins can do everything, including API keys and Higgsfield.</p>
            ) : !locked && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold">Manage access · {u.permissions.length} features enabled</summary>
                <div className="my-3 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold">Apply access preset</span>
                  {([
                    ["Social manager", ["social.publish", "social.connect", "cloud.connect", "social.analytics", "social.comments", "whatsapp.agent"]],
                    ["Video editor", ["tools.editor"]],
                    ["Analyst", ["social.analytics"]],
                    ["Role defaults", roles[u.role] ?? []],
                  ] as [string, string[]][]).map(([label, grants]) => (
                    <Button key={label} disabled={busy || !grants.length || grants.some((key) => !permissions[key])}
                      onClick={() => window.confirm("Replace access for " + u.email + " with " + label + "?\n\n" + grants.map((key) => permissions[key]).join("\n")) &&
                        update(u.id, label === "Role defaults" ? { reset_permissions: true } : { permissions: grants }, "Access updated.")}>{label}</Button>
                  ))}
                </div>
                {!u.permissions.includes("social.publish") && u.permissions.some((p) => ["cloud.connect", "social.connect", "social.report"].includes(p)) &&
                  <p className="mb-3 text-xs text-amber-700 dark:text-amber-300">Enable Social Hub so this member can use the selected Social Hub features.</p>}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(permissions).map(([key, label]) => {
                  const on = u.permissions.includes(key);
                  return (
                    <button key={key} type="button" role="checkbox" aria-checked={on} disabled={busy}
                      onClick={() => update(u.id, { permissions: on ? u.permissions.filter((p) => p !== key) : [...u.permissions, key] })}
                      className={cn("flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs cursor-pointer transition-colors disabled:opacity-60",
                        on ? "border-emerald-500/40 bg-emerald-500/[0.07] text-zinc-900 dark:text-white"
                          : "border-zinc-200 dark:border-white/10 text-zinc-500 hover:bg-zinc-50 dark:hover:bg-white/[0.04]")}>
                      <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                        on ? "border-emerald-600 bg-emerald-600 text-white" : "border-zinc-300 dark:border-white/20")}>
                        {on && <Check className="h-3 w-3" />}
                      </span>
                      {label}
                    </button>
                  );
                })}
              </div>
              </details>
            )}
          </section>
        );
      })}
    </div>
  );
}
