"use client";

import React, { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/session";
import { Button, Card, Notice, inputClass, useAction } from "@/components/hub/ui";

interface Status { installed: boolean; connected: boolean; detail: string }

export default function HiggsfieldPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [link, setLink] = useState("");
  const [callback, setCallback] = useState("");
  const { message, busy, run } = useAction();
  const load = useCallback(async () => setStatus(await request<Status>("/api/admin/higgsfield")), []);
  useEffect(() => { run(load); }, [run, load]);

  const start = () => {
    // open the window inside the click, so the browser does not block it
    const popup = window.open("about:blank", "_blank");
    run(async () => {
      try {
        const { url } = await request<{ url: string }>("/api/admin/higgsfield/login", "POST");
        setLink(url);
        if (popup) popup.location.href = url;
      } catch (err) {
        popup?.close();
        throw err;
      }
    });
  };

  return (
    <Card title="Higgsfield CLI" hint="Runs in its own locked-down container. Only admins can see or use this.">
      <Notice message={message} />
      {!status ? <p className="text-xs text-zinc-500">Checking...</p> : (
        <>
          <p className="text-sm">
            <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full ${status.connected ? "bg-emerald-500" : "bg-rose-500"}`} />
            {status.connected ? "Signed in" : status.installed ? "Not signed in" : "Not available"}
          </p>
          {status.detail && (
            <pre className="text-[11px] whitespace-pre-wrap rounded-xl bg-zinc-100 dark:bg-white/[0.04] p-3">{status.detail}</pre>
          )}
          <div className="flex gap-2">
            {status.connected ? (
              <Button variant="danger" disabled={busy} onClick={() => window.confirm("Sign Higgsfield out?") && run(async () => {
                setStatus(await request<Status>("/api/admin/higgsfield/logout", "POST"));
              }, "Signed out.")}>Log out</Button>
            ) : status.installed && (
              <Button variant="primary" disabled={busy} onClick={start}>Log in to Higgsfield</Button>
            )}
            <Button disabled={busy} onClick={() => run(load)}>Refresh</Button>
          </div>
          {link && !status.connected && (
            <div className="space-y-2 rounded-xl border border-zinc-200 dark:border-white/10 p-3">
              <ol className="list-decimal pl-5 text-xs space-y-1">
                <li>Approve access in the Higgsfield window (<a className="underline" href={link} target="_blank" rel="noreferrer">open it again</a>).</li>
                <li>The window then shows a page that <b>cannot be reached</b>. That is expected.</li>
                <li>Copy the whole address from its address bar (it starts with <code>http://localhost:8765/callback</code>) and paste it here.</li>
              </ol>
              <input aria-label="Address copied from the Higgsfield window" className={inputClass} autoComplete="off"
                placeholder="http://localhost:8765/callback?code=..." value={callback} onChange={(e) => setCallback(e.target.value)} />
              <Button variant="primary" disabled={busy || !callback} onClick={() => run(async () => {
                setStatus(await request<Status>("/api/admin/higgsfield/callback", "POST", { url: callback }));
                setCallback("");
                setLink("");
              }, "Higgsfield is signed in.")}>Finish sign-in</Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
