"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth, StudioUser } from "@/context/AuthContext";
import { request } from "@/lib/session";
import { Button, Card, Notice, Tabs, inputClass, useAction } from "@/components/hub/ui";
import { AdminSignIn, Backups, ServerKeys, ServerUsage } from "@/components/hub/AdminSections";
import Link from "next/link";

type AdminUser = StudioUser & { status: string; primary: boolean; needs_code: boolean; google: boolean };
interface Field { name: string; secret: boolean; set: boolean; value: string }
interface Integration { provider: string; label: string; console: string; configured: boolean; redirect_uri: string | null; fields: Field[] }
interface Event { actor: string; action: string; target: string; created_at: string }

// What the admin has to do once on each provider's site, in order.
const STEPS: Record<string, string[]> = {
  google: ["Create a project, then enable YouTube Data API v3 and Google Drive API.",
    "OAuth consent screen: External, add your domain and the /privacy and /terms links.",
    "Credentials, Create OAuth client ID, type Web application, paste the redirect URI below.",
    "Add your users as test users until Google verifies the app."],
  meta: ["Create an app of type Business and add the Facebook Login product.",
    "Paste the redirect URI below under Valid OAuth Redirect URIs.",
    "Set the privacy policy URL to your /privacy page.",
    "Until App Review passes, only people added as testers in the app can connect."],
  linkedin: ["Create an app linked to your LinkedIn company page.",
    "Request the products Share on LinkedIn and Sign In with LinkedIn using OpenID Connect.",
    "Auth tab: paste the redirect URI below."],
  microsoft: ["App registrations, New registration, any organisation and personal accounts.",
    "Redirect URI: platform Web, paste the one below.",
    "Certificates & secrets: create a client secret and copy its Value, not its ID."],
  smtp: ["For Gmail: host smtp.gmail.com, port 587, username and from address your Gmail.",
    "Turn on 2-step verification and create an App password; use that as the password."],
  apify: ["Create a free account and copy the API token from Settings, Integrations."],
  hostinger: ["hPanel, Profile, API: create a token and paste it here."],
};

export default function HqPage() {
  const { user, loading, isAdmin, signOut } = useAuth();
  if (loading) return <p className="p-10 text-center text-xs text-zinc-500">Loading...</p>;
  if (!user) return <AdminSignIn />;
  if (!isAdmin) {
    return (
      <p className="p-10 text-center text-xs">
        This page is for admins. <Link className="underline" href="/">Go back</Link>
      </p>
    );
  }
  return (
    <div className="px-4 sm:px-8 py-6 space-y-4">
      <div className="max-w-4xl mx-auto flex justify-end gap-4 text-xs font-bold">
        <Link href="/">Open studio</Link>
        <Link href="/account">My account</Link>
        <button type="button" className="text-rose-500 cursor-pointer" onClick={signOut}>Sign out</button>
      </div>
      <Panel />
    </div>
  );
}

function Panel() {
  const { user: me } = useAuth();
  const [tab, setTab] = useState<"users" | "keys" | "integrations" | "server" | "backups" | "higgsfield" | "activity">("users");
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

  const showCode = (email: string, code: string) =>
    setMessage({ text: `The email could not be sent (set up Email in Integrations). Give ${email} this activation code:\n${code}` });

  const update = (id: string, body: unknown, success = "Saved.") => {
    let code: string | null = null;
    return run(async () => {
      const data = await request<{ activation_code: string | null; user: { email: string } }>(`/api/admin/users/${id}`, "PATCH", body);
      code = data.activation_code;
      await loadUsers();
      if (code) window.setTimeout(() => showCode(data.user.email, code as string));
    }, success);
  };

  const togglePermission = (user: AdminUser, key: string, on: boolean) =>
    update(user.id, { permissions: on ? [...user.permissions, key] : user.permissions.filter((p) => p !== key) });

  return (
    <div className="space-y-4 max-w-4xl w-full mx-auto">
      <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Admin</h1>
      <Tabs tabs={[["users", "Users"], ["keys", "AI keys"], ["integrations", "Integrations"], ["server", "Server & storage"],
        ["backups", "Backups"], ["higgsfield", "Higgsfield CLI"], ["activity", "Activity"]]}
        active={tab} onChange={(t) => { setTab(t); setMessage(null); }} />
      <Notice message={message} />

      {tab === "users" && users.map((u) => (
        <Card key={u.id} title={`${u.name}${u.id === me?.id ? " (you)" : ""}${u.primary ? " · first admin" : ""}`}
          hint={`${u.email} · ${u.status}${u.google ? " · Google" : ""}${u.needs_code ? " · has not used the activation code yet" : ""}`}>
          {u.id !== me?.id && !u.primary && (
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
                {u.needs_code && u.status === "active" && (
                  <Button disabled={busy} onClick={() => run(async () => {
                    const data = await request<{ activation_code: string | null }>(`/api/admin/users/${u.id}/resend-code`, "POST");
                    if (data.activation_code) window.setTimeout(() => showCode(u.email, data.activation_code as string));
                  }, "New code emailed.")}>New code</Button>
                )}
                <select aria-label={`Role of ${u.name}`} className={`${inputClass} !w-auto`} value={u.role} disabled={busy}
                  onChange={(e) => (e.target.value !== "admin" || window.confirm(`Make ${u.email} an admin? They get full control, including API keys.`))
                    && update(u.id, { role: e.target.value }, "Role changed; permissions reset to that role.")}>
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
            ? `Approval requests go to ${adminEmail}, and new users get their activation code by email.`
            : item.provider === "apify" ? "Lets users analyse any public Instagram profile. Each lookup uses your Apify credit."
            : item.provider === "hostinger" ? "Shows your VPS plan, CPU, memory, disk and traffic under Server & storage."
            : item.provider === "google" ? "One app for YouTube, Drive and \"Sign in with Google\". Users only click Allow."
            : "Create one developer app and paste its ID and secret. Users then only click Connect."}>
          <p className="text-xs">
            <a className="underline text-emerald-600" href={item.console} target="_blank" rel="noreferrer">Open developer console</a>
          </p>
          {item.redirect_uri && <p className="text-xs break-all">Redirect URI to register: <code className="select-all">{item.redirect_uri}</code>{" "}
            <Button className="!py-1" onClick={() => run(() => navigator.clipboard.writeText(item.redirect_uri!), "Redirect URI copied.")}>Copy</Button></p>}
          <details className="text-xs text-zinc-500">
            <summary className="cursor-pointer font-bold">How to get these</summary>
            <ol className="list-decimal pl-5 pt-2 space-y-1">{(STEPS[item.provider] ?? []).map((s) => <li key={s}>{s}</li>)}</ol>
          </details>
          <div className="grid sm:grid-cols-2 gap-2">
            {item.fields.map((f) => (
              <input aria-label={`${f.name.replace("_", " ")}${f.set && f.secret ? " (saved)" : ""}`} key={f.name} className={inputClass} type={f.secret ? "password" : "text"} autoComplete="off"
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
            {item.provider !== "smtp" && item.configured && (
              <Button disabled={busy} onClick={() => run(async () => {
                const reply = await request<{ message: string }>(`/api/admin/integrations/${item.provider}/check`, "POST");
                setMessage({ text: reply.message });
              })}>Test keys</Button>
            )}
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

      {tab === "keys" && <ServerKeys />}
      {tab === "server" && <ServerUsage />}
      {tab === "backups" && <Backups />}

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
