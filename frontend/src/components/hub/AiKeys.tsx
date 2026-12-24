"use client";

import React, { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/session";
import { Button, Card, Notice, inputClass, useAction, PasswordInput, Select } from "@/components/hub/ui";

interface Provider { id: string; label: string; default_model: string; get_key: string; saved: boolean; model: string; default: boolean }

/** The signed-in user's own AI keys. Stored encrypted, never shown again. */
export default function AiKeys() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [values, setValues] = useState<Record<string, { key?: string; model?: string }>>({});
  const { message, busy, run } = useAction();
  const [models, setModels] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => setProviders((await request<{ providers: Provider[] }>("/api/ai/keys")).providers), []);
  useEffect(() => { run(load); }, [run, load]);

  return (
    <Card title="Your AI keys" hint="The brain for captions, post reviews, reports, comment replies and the WhatsApp assistant. One key is enough; Gemini and Groq have free tiers.">
      <Notice message={message} />
      <details className="text-xs text-zinc-500">
        <summary className="cursor-pointer font-semibold">Can I sign in with my Claude, ChatGPT or Gemini plan instead?</summary>
        <p className="mt-1">No. Anthropic and Google do not allow other apps to run on a personal plan login, and accounts can be blocked for it. OpenAI asks apps to use API keys. An API key is the allowed way, and you pay only for what you use.
          Claude Max, Ultra and Team plans include monthly API credits: claim them on claude.ai, then create a key in the Claude Console.</p>
      </details>
      {providers.map((p) => (
        <div key={p.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
          <p className="text-xs">
            <b>{p.label}</b> {p.saved && <span className="text-emerald-600">✓ saved{p.default && " · in use"}</span>}{" · "}
            <a className="underline" href={p.get_key} target="_blank" rel="noreferrer">get a key</a>
          </p>
          <div className="grid sm:grid-cols-2 gap-2">
            <PasswordInput aria-label="Paste API key" autoComplete="off" placeholder="Paste API key"
              value={values[p.id]?.key ?? ""} onChange={(e) => setValues({ ...values, [p.id]: { ...values[p.id], key: e.target.value } })} />
            {models[p.id] ? (
              <Select aria-label={`Model for ${p.label}`} value={p.model} onChange={(e) => run(async () => {
                await request(`/api/ai/model/${p.id}`, "PUT", { model: e.target.value });
                await load();
              }, "Model changed.")}>
                <option value="">{`Default (${p.default_model})`}</option>
                {models[p.id].map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            ) : (
              <input aria-label={`Model (default ${p.default_model})`} className={inputClass} placeholder={`Model (default ${p.default_model})`}
                value={values[p.id]?.model ?? p.model} onChange={(e) => setValues({ ...values, [p.id]: { ...values[p.id], model: e.target.value } })} />
            )}
          </div>
          {p.id === "claude" && <p className="text-[11px] text-zinc-500">For many short WhatsApp answers, claude-haiku-5-5 costs far less than the default. Claude Opus 5.6 needs 30-day data retention on your Anthropic account.</p>}
          <div className="flex flex-wrap gap-2">
            {p.saved && !p.default && <Button disabled={busy} onClick={() => run(async () => { await request(`/api/ai/default/${p.id}`, "PUT"); await load(); }, "This AI is used from now on.")}>Use this one</Button>}
            <Button variant="primary" disabled={busy || !values[p.id]?.key} onClick={() => run(async () => {
              await request(`/api/ai/keys/${p.id}`, "PUT", { key: values[p.id]?.key, model: values[p.id]?.model ?? "" });
              setValues({ ...values, [p.id]: {} });
              await load();
            }, "Key checked and saved.")}>Test and save</Button>
            {p.saved && (
              <Button disabled={busy} onClick={() => run(async () => {
                const data = await request<{ models: string[] }>(`/api/ai/models/${p.id}`);
                setModels((m) => ({ ...m, [p.id]: data.models }));
              }, "Latest models loaded.")}>Latest models</Button>
            )}
            {p.saved && (
              <Button variant="danger" onClick={() => run(async () => { await request(`/api/ai/keys/${p.id}`, "DELETE"); await load(); }, "Removed.")}>
                Remove
              </Button>
            )}
          </div>
        </div>
      ))}
    </Card>
  );
}
