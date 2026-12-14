"use client";

import React, { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/session";
import { Button, Card, Notice, inputClass, useAction, PasswordInput, Select } from "@/components/hub/ui";

interface Provider { id: string; label: string; default_model: string; get_key: string; saved: boolean; model: string }

/** The signed-in user's own AI keys. Stored encrypted, never shown again. */
export default function AiKeys() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [values, setValues] = useState<Record<string, { key?: string; model?: string }>>({});
  const { message, busy, run } = useAction();
  const [models, setModels] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => setProviders((await request<{ providers: Provider[] }>("/api/ai/keys")).providers), []);
  useEffect(() => { run(load); }, [run, load]);

  return (
    <Card title="Your AI keys" hint="Used for captions, post analysis and Instagram reports. One key is enough; Gemini and Groq have free tiers.">
      <Notice message={message} />
      {providers.map((p) => (
        <div key={p.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
          <p className="text-xs">
            <b>{p.label}</b> {p.saved && <span className="text-emerald-600">✓ saved</span>}{" · "}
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
          <div className="flex gap-2">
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
