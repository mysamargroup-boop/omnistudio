"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth, StudioUser } from "@/context/AuthContext";
import { request } from "@/lib/session";
import { Button, Card, Notice, Tabs, inputClass, useAction } from "@/components/hub/ui";

type AdminUser = StudioUser & { status: string };
interface Field { name: string; secret: boolean; set: boolean; value: string }
interface Integration { provider: string; label: string; console: string; configured: boolean; redirect_uri: string | null; fields: Field[] }
interface Event { actor: string; action: string; target: string; created_at: string }

export default function AdminPage() {
  const { user: me } = useAuth();
  const [tab, setTab] = useState<"users" | "integrations" | "higgsfield" | "activity">("users");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<Record<string, string[]>>({});
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [adminEmail, setAdminEmail] = useState("");
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [higgs, setHiggs] = useState<{ installed: boolean; connected: boolean; detail: string } | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const { message, setMessage, busy, run } = useAction();

  const loadUsers = useCallback(async () => {
    const data = await request<{ users: AdminUser[]; roles: Record<string, string[]>; permissions: Record<string, string> }>("/api/admin/users");
    setUsers(data.users);
    setRoles(data.roles);
    setPermissions(data.permissions);
  }, []);
  const loadIntegrations = useCallback(async () => {
    const data = await request<{ integrations: Integration[]; admin_email: string }>("/api/admin/integrations");
    setIntegrations(data.integrations);
    setAdminEmail(data.admin_email);
  }, []);

  useEffect(() => {
    run(async () => {
      if (tab === "users") await loadUsers();
      if (tab === "integrations") await loadIntegrations();
      if (tab === "higgsfield") setHiggs(await request("/api/admin/higgsfield"));
      if (tab === "activity") setEvents((await request<{ events: Event[] }>("/api/admin/audit")).events);
    });
  }, [tab, run, loadUsers, loadIntegrations]);

  const update = (id: string, body: unknown, success = "Saved.") =>
    run(async () => { await request(`/api/admin/users/${id}`, "PATCH", body); await loadUsers(); }, success);

  const togglePermission = (user: AdminUser, key: string, on: boolean) =>
    update(user.id, { permissions: on ? [...user.permissions, key] : user.permissions.filter((p) => p !== key) });

  return (
    <div className="space-y-4 max-w-4xl w-full mx-auto">
      <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Admin</h1>
      <Tabs tabs={[["users", "Users"], ["integrations", "Integrations"], ["higgsfield", "Higgsfield CLI"], ["activity", "Activity"]]}
        active={tab} onChange={(t) => { setTab(t); setMessage(null); }} />
      <Notice message={message} />

      {tab === "users" && users.map((u) => (
        <Card key={u.id} title={`${u.name}${u.id === me?.id ? " (you)" : ""}`} hint={`${u.email} · ${u.status}`}>
          {u.id !== me?.id && (
            <>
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
                <select className={`${inputClass} !w-auto`} value={u.role} disabled={busy}
                  onChange={(e) => update(u.id, { role: e.target.value }, "Role changed; permissions reset to that role.")}>
                  {Object.keys(roles).map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <Button onClick={() => window.confirm(`Reset the password of ${u.email}?`) && run(async () => {
                  const data = await request<{ temporary_password: string }>(`/api/admin/users/${u.id}/reset-password`, "POST");
                  setMessage({ text: `Temporary password for ${u.email} (shown once):\n${data.temporary_password}` });
                })}>Reset password</Button>
                <Button variant="danger" onClick={() => window.confirm(`Delete ${u.email} with their connections, files and posts? This cannot be undone.`)
                  && run(async () => { await request(`/api/admin/users/${u.id}`, "DELETE"); await loadUsers(); }, "Deleted.")}>Delete</Button>
              </div>
              {u.role !== "admin" && (
                <div className="grid sm:grid-cols-2 gap-1">
                  {Object.entries(permissions).map(([key, label]) => (
                    <label key={key} className="flex items-start gap-2 text-xs cursor-pointer">
                      <input type="checkbox" className="mt-0.5" disabled={busy} checked={u.permissions.includes(key)}
                        onChange={(e) => togglePermission(u, key, e.target.checked)} />
                      {label}
                    </label>
                  ))}
                </div>
              )}
              {u.role === "admin" && <p className="text-xs text-amber-500">Admins can do everything, including API keys and Higgsfield.</p>}
            </>
          )}
        </Card>
      ))}

      {tab === "integrations" && integrations.map((item) => (
        <Card key={item.provider} title={`${item.label}${item.configured ? " ✓" : ""}`}
          hint={item.provider === "smtp"
            ? `Approval requests are emailed to ${adminEmail}. Without this, approve from the Users tab.`
            : "Create one developer app and paste its ID and secret. Users then only click Connect."}>
          <p className="text-xs">
            <a className="underline text-emerald-600" href={item.console} target="_blank" rel="noreferrer">Open developer console</a>
          </p>
          {item.redirect_uri && <p className="text-xs break-all">Redirect URI to register: <code className="select-all">{item.redirect_uri}</code></p>}
          <div className="grid sm:grid-cols-2 gap-2">
            {item.fields.map((f) => (
              <input key={f.name} className={inputClass} type={f.secret ? "password" : "text"} autoComplete="off"
                placeholder={`${f.name.replace("_", " ")}${f.set && f.secret ? " (saved)" : ""}`}
                value={values[item.provider]?.[f.name] ?? f.value}
                onChange={(e) => setValues({ ...values, [item.provider]: { ...values[item.provider], [f.name]: e.target.value } })} />
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="primary" disabled={busy} onClick={() => run(async () => {
              await request(`/api/admin/integrations/${item.provider}`, "PUT", values[item.provider] ?? {});
              setValues({ ...values, [item.provider]: {} });
              await loadIntegrations();
            }, "Saved.")}>Save</Button>
            {item.provider === "smtp" && item.configured && (
              <Button disabled={busy} onClick={() => run(() => request("/api/admin/integrations/smtp/test", "POST"), "Test email sent.")}>
                Send test email
              </Button>
            )}
            {item.configured && (
              <Button variant="danger" onClick={() => window.confirm(`Remove ${item.label} settings?`) && run(async () => {
                await request(`/api/admin/integrations/${item.provider}`, "DELETE"); await loadIntegrations();
              }, "Removed.")}>Remove</Button>
            )}
          </div>
        </Card>
      ))}

      {tab === "higgsfield" && higgs && (
        <Card title="Higgsfield CLI" hint="Only the admin can see or use this.">
          <p className="text-xs">Installed: <b>{higgs.installed ? "Yes" : "No"}</b> · Signed in: <b>{higgs.connected ? "Yes" : "No"}</b></p>
          <pre className="text-[11px] whitespace-pre-wrap rounded-xl bg-zinc-100 dark:bg-white/[0.04] p-3">{higgs.detail}</pre>
          {higgs.installed && !higgs.connected && (
            <p className="text-xs">To sign in, run this on the server, then open the link it prints:<br />
              <code className="select-all break-all">docker exec -it -e HOME=/app/outputs/.private/higgsfield omnistudio-omni-backend-1 higgsfield auth login</code></p>
          )}
        </Card>
      )}

      {tab === "activity" && (
        <Card title="Recent activity">
          <ul className="text-[11px] font-mono space-y-1">
            {events.map((e, i) => <li key={i}>{e.created_at} · {e.actor} · {e.action} · {e.target}</li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
