"use client";

import SocialIcon from "@/components/social/SocialIcons";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { request } from "@/lib/session";
import { Button, Card, Notice, PasswordInput, Tabs, inputClass, useAction } from "@/components/hub/ui";
import Activity from "@/components/hub/Activity";
import AdminUsers from "@/components/hub/AdminUsers";
import HiggsfieldPanel from "@/components/hub/HiggsfieldPanel";
import SetupGuide from "@/components/hub/SetupGuide";
import { AdminSignIn, Backups, LiveModels, ServerKeys, ServerUsage } from "@/components/hub/AdminSections";
import Link from "next/link";

interface Field { name: string; secret: boolean; set: boolean; value: string; optional?: boolean }
interface Integration { provider: string; label: string; console: string; configured: boolean; redirect_uri: string | null; webhook_url: string | null; verify_token: string | null; fields: Field[] }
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
  whatsapp: ["Use a Meta app of type Business that belongs to a verified business, and add the WhatsApp and Facebook Login for Business products. Client id and secret are the App ID and App secret (App settings, Basic).",
    "Facebook Login for Business, Settings: turn on Login with the JavaScript SDK, and add this site's address to Allowed Domains and Valid OAuth Redirect URIs.",
    "Facebook Login for Business, Configurations: create one with the WhatsApp Embedded Signup variation and the permissions whatsapp_business_management and whatsapp_business_messaging. Paste its ID as config id.",
    "WhatsApp, Configuration: paste the webhook URL and verify token below, then subscribe to messages, account_update and smb_message_echoes.",
    "Request Advanced Access for both permissions in App Review and switch the app to Live. Until then only people with a role in the app can connect."],
  instagram: ["In the Meta app, add Instagram and choose API setup with Instagram login. Copy the Instagram app ID and secret from there.",
    "Business login settings: paste the redirect URI below.",
    "For comment automation: in Webhooks, paste the webhook URL and verify token below and subscribe to comments, messages and messaging_postbacks.",
    "App Review: request instagram_business_basic, content_publish, manage_comments, manage_insights and, for private messages, manage_messages. Until then only Instagram testers added to the app can connect."],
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
      <div className="max-w-6xl mx-auto flex justify-end gap-4 text-xs font-bold">
        <Link href="/">Open studio</Link>
        <Link href="/account">My account</Link>
        <button type="button" className="text-rose-500 cursor-pointer" onClick={signOut}>Sign out</button>
      </div>
      <Panel />
    </div>
  );
}

function Panel() {
  const [tab, setTab] = useState<"setup" | "users" | "keys" | "integrations" | "server" | "backups" | "higgsfield" | "activity">("users");
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [adminEmail, setAdminEmail] = useState("");
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const { message, setMessage, busy, run } = useAction();

  const loadIntegrations = useCallback(async () => {
    const data = await request<{ integrations: Integration[]; admin_email: string }>("/api/admin/integrations");
    setIntegrations(data.integrations);
    setAdminEmail(data.admin_email);
  }, []);

  useEffect(() => {
    if (tab === "integrations") run(loadIntegrations);
  }, [tab, run, loadIntegrations]);

  return (
    <div className="space-y-4 max-w-6xl w-full mx-auto">
      <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Admin</h1>
      <Tabs tabs={[["users", "Users"], ["setup", "Setup"], ["keys", "AI keys"], ["integrations", "Integrations"], ["server", "Server & storage"],
        ["backups", "Backups"], ["higgsfield", "Higgsfield CLI"], ["activity", "Activity"]]}
        active={tab} onChange={(t) => { setTab(t); setMessage(null); }} />
      <Notice message={message} />

      {tab === "users" && <AdminUsers />}
      {tab === "setup" && <SetupGuide onOpen={setTab} />}

      {tab === "integrations" && <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <strong>{integrations.filter((item) => item.configured).length} of {integrations.length} integrations configured</strong>
        <Button disabled={busy} onClick={() => run(loadIntegrations)}>Refresh status</Button>
      </div>}
      {tab === "integrations" && integrations.map((item) => (
        <Card key={item.provider} title={<>
          <SocialIcon platform={item.provider} size={32}/>
          <span className="flex-1">{item.label}</span>
          <span className={"text-xs " + (item.configured ? "text-emerald-600" : "text-amber-600")}>{item.configured ? "Configured" : "Setup needed"}</span>
        </>}
          hint={item.provider === "smtp"
            ? `Approval requests go to ${adminEmail}, and new users get their activation code by email.`
            : item.provider === "meta" ? "Facebook Pages and linked Instagram professional accounts share this app. Use Test keys to verify the app credentials. Each member approves their own connection."
            : item.provider === "apify" ? "Lets users analyse any public Instagram profile. Each lookup uses your Apify credit."
            : item.provider === "hostinger" ? "Shows your VPS plan, CPU, memory, disk and traffic under Server & storage."
            : item.provider === "whatsapp" ? "Set up once. Your clients then connect their own number in one window."
            : item.provider === "google" ? "One app for YouTube, Drive and \"Sign in with Google\". Users only click Allow."
            : "Create one developer app and paste its ID and secret. Users then only click Connect."}>
          <p className="text-xs">
            <a className="underline text-emerald-600" href={item.console} target="_blank" rel="noreferrer">Open developer console</a>
          </p>
          {item.redirect_uri && <p className="text-xs break-all">Redirect URI to register: <code className="select-all">{item.redirect_uri}</code>{" "}
            <Button className="!py-1" onClick={() => run(() => navigator.clipboard.writeText(item.redirect_uri!), "Redirect URI copied.")}>Copy</Button></p>}
          {([["Webhook URL", item.webhook_url], ["Verify token", item.verify_token]] as const).map(([name, value]) => value && (
            <p key={name} className="text-xs break-all">{name}: <code className="select-all">{value}</code>{" "}
              <Button className="!py-1" onClick={() => run(() => navigator.clipboard.writeText(value), `${name} copied.`)}>Copy</Button></p>
          ))}
          <details className="text-xs text-zinc-500">
            <summary className="cursor-pointer font-bold">How to get these</summary>
            <ol className="list-decimal pl-5 pt-2 space-y-1">{(STEPS[item.provider] ?? []).map((s) => <li key={s}>{s}</li>)}</ol>
          </details>
          <div className="grid sm:grid-cols-2 gap-2">
            {item.fields.map((f) => {
              const label = `${f.name.replace("_", " ")}${f.set && f.secret ? " (saved)" : ""}${f.optional ? " (optional: choosing Drive files)" : ""}`;
              const props = {
                "aria-label": label, placeholder: label, autoComplete: "off", value: values[item.provider]?.[f.name] ?? f.value,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  setValues({ ...values, [item.provider]: { ...values[item.provider], [f.name]: e.target.value } }),
              };
              return f.secret ? <PasswordInput key={f.name} {...props} /> : <input key={f.name} className={inputClass} {...props} />;
            })}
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
                setMessage({ text: item.label + " · " + reply.message });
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

      {tab === "keys" && <><ServerKeys /><LiveModels /></>}
      {tab === "server" && <ServerUsage />}
      {tab === "backups" && <Backups />}

      {tab === "higgsfield" && <HiggsfieldPanel />}
      {tab === "activity" && <Activity />}
    </div>
  );
}
