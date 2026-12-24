"use client";

import SocialIcon from "@/components/social/SocialIcons";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, Copy } from "lucide-react";
import { request } from "@/lib/session";
import { Button, Card, Notice, useAction } from "@/components/hub/ui";

interface App { provider: string; label: string; configured: boolean; redirect_uri: string | null; webhook_url: string | null; verify_token: string | null; console: string }
interface Setup { urls: Record<string, string>; apps: App[] }

export default function SetupGuide({ onOpen }: { onOpen: (tab: "integrations" | "keys" | "higgsfield") => void }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const { message, run } = useAction();
  const load = useCallback(async () => setSetup(await request<Setup>("/api/admin/setup")), []);
  useEffect(() => { run(load); }, [run, load]);

  const copy = (text: string) => run(() => navigator.clipboard.writeText(text), "Copied.");
  const row = (label: string, value: string) => (
    <div key={label} className="flex items-center gap-2 text-xs">
      <span className="w-32 shrink-0 text-zinc-500">{label}</span>
      <code className="min-w-0 flex-1 break-all select-all">{value}</code>
      <Button className="!px-2 !py-1" aria-label={`Copy ${label}`} onClick={() => copy(value)}><Copy className="h-3.5 w-3.5" /></Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <Notice message={message} />
      <Card title="Connections" hint="Each one is set up once, from this panel. No code or redeploy.">
        {setup?.apps.map((app) => (
          <div key={app.provider} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {app.configured ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Circle className="h-4 w-4 text-zinc-400" />}
              <SocialIcon platform={app.provider} size={26}/><b className="flex-1 text-xs">{app.label}</b>
              <a className="text-xs underline" href={app.console} target="_blank" rel="noreferrer">Console</a>
              <Button onClick={() => onOpen("integrations")}>{app.configured ? "Change" : "Set up"}</Button>
            </div>
            {app.redirect_uri && row("Redirect URI", app.redirect_uri)}
            {app.webhook_url && row("Webhook URL", app.webhook_url)}
            {app.verify_token && row("Verify token", app.verify_token)}
            {app.provider === "google" && <ol className="list-decimal space-y-0.5 pl-5 text-[11px] text-zinc-500">
              <li>Scopes on the Data access screen: openid, email, profile, youtube.upload, youtube.readonly and drive.file. Nothing else.</li>
              <li>For choosing Drive files: enable the Google Picker API and Google Drive API, then create an API key restricted to this site and the Picker API.</li>
              <li>Paste that key as picker key, and the project number (Cloud console home page) as project number.</li>
            </ol>}
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onOpen("keys")}>AI keys</Button>
          <Button onClick={() => onOpen("higgsfield")}>Higgsfield sign-in</Button>
        </div>
      </Card>
      <Card title="Addresses the consoles ask for" hint="Paste these on the Google branding screen and in the Meta, LinkedIn and Microsoft app settings.">
        {setup && Object.entries(setup.urls).map(([label, value]) => row(label, value))}
      </Card>
    </div>
  );
}
