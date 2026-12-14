"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { getApiBase } from "@/lib/api";
import { getToken, request } from "@/lib/session";
import OmniLogo from "@/components/ui/OmniLogo";
import { Button, Card, Notice, inputClass, useAction, Select, PasswordInput } from "@/components/hub/ui";

/** Sign-in for /hq, plus the one-time creation of the first admin. */
export function AdminSignIn() {
  const { login, register } = useAuth();
  const [setup, setSetup] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", setup_code: "" });
  const { message, setMessage, busy, run } = useAction();
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form className="w-full max-w-sm space-y-3" onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (setup) setMessage({ text: await register(form) });
          else await login(form.email, form.password);
        });
      }}>
        <div className="flex flex-col items-center gap-2">
          <OmniLogo size={40} />
          <h1 className="text-lg font-extrabold">Admin {setup ? "setup" : "sign in"}</h1>
        </div>
        {setup && <input aria-label="Your name" className={inputClass} placeholder="Your name" required {...field("name")} />}
        <input aria-label="Admin email" className={inputClass} type="email" placeholder="Admin email" required autoComplete="email" {...field("email")} />
        <PasswordInput aria-label="Password" placeholder="Password" required minLength={setup ? 10 : undefined}
          autoComplete={setup ? "new-password" : "current-password"} {...field("password")} />
        {setup && <PasswordInput aria-label="Server setup code" placeholder="Server setup code" required {...field("setup_code")} />}
        <Button type="submit" variant="primary" className="w-full py-2.5" disabled={busy}>
          {setup ? "Create admin account" : "Sign in"}
        </Button>
        <Notice message={message} />
        {!setup && (
          <button type="button" className="block mx-auto text-[11px] text-zinc-500 underline cursor-pointer" disabled={busy} onClick={() => {
            if (!form.email) return setMessage({ text: "Type your email above, then press Forgot password.", error: true });
            let reply = "";
            run(async () => {
              reply = (await request<{ message: string }>("/api/auth/forgot", "POST", { email: form.email })).message;
            }).then((ok) => ok && setMessage({ text: reply }));
          }}>Forgot password?</button>
        )}
        <button type="button" className="block mx-auto text-[11px] text-zinc-500 underline cursor-pointer" onClick={() => setSetup(!setup)}>
          {setup ? "I already have an admin account" : "First time: create the admin account"}
        </button>
      </form>
    </div>
  );
}

interface ServerKey { name: string; label: string; get_key: string; masked: string }

export function ServerKeys() {
  const [keys, setKeys] = useState<ServerKey[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, { ok: boolean; detail: string }>>({});
  const { message, busy, run } = useAction();
  const load = useCallback(async () => setKeys((await request<{ keys: ServerKey[] }>("/api/admin/keys")).keys), []);
  useEffect(() => { run(load); }, [run, load]);

  const test = async (name: string) => {
    const result = await request<{ ok: boolean; detail: string }>(`/api/admin/keys/${name}/test`, "POST");
    setResults((r) => ({ ...r, [name]: result }));
  };

  return (
    <Card title="AI keys for video, image and voice generation" hint="Only admins see these. Paste a key, save, and it is tested at once.">
      <Notice message={message} />
      {keys.map((k) => (
        <div key={k.name} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
          <p className="text-xs"><b>{k.label}</b> {k.masked && <span className="text-zinc-500">{k.masked}</span>}{" · "}
            <a className="underline" href={k.get_key} target="_blank" rel="noreferrer">get a key</a></p>
          <div className="flex flex-wrap gap-2">
            <div className="w-72 max-w-full">
              <PasswordInput aria-label="New key" autoComplete="off" placeholder="New key"
                value={values[k.name] ?? ""} onChange={(e) => setValues({ ...values, [k.name]: e.target.value })} />
            </div>
            <Button variant="primary" disabled={busy || !values[k.name]} onClick={() => run(async () => {
              await request(`/api/admin/keys/${k.name}`, "PUT", { value: values[k.name] });
              setValues({ ...values, [k.name]: "" });
              await load();
              await test(k.name);
            }, "Saved.")}>Save</Button>
            <Button disabled={busy || !k.masked} onClick={() => run(() => test(k.name))}>Test</Button>
          </div>
          {results[k.name] && (
            <p className={`text-[11px] break-all ${results[k.name].ok ? "text-emerald-600" : "text-rose-500"}`}>{results[k.name].detail}</p>
          )}
        </div>
      ))}
    </Card>
  );
}

const size = (bytes: number) => {
  if (!bytes) return "0";
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${(bytes / 1024 ** unit).toFixed(unit > 1 ? 1 : 0)} ${["B", "KB", "MB", "GB", "TB"][unit]}`;
};

function Meter({ label, used, total, text }: { label: string; used: number; total: number; text: string }) {
  const percent = total ? Math.min((used / total) * 100, 100) : 0;
  return (
    <div className="text-xs space-y-1">
      <div className="flex justify-between gap-2"><b>{label}</b><span className="text-zinc-500">{text} ({percent.toFixed(0)}%)</span></div>
      <div className="h-2 rounded bg-zinc-200 dark:bg-white/10">
        <div className={`h-2 rounded ${percent > 85 ? "bg-rose-500" : "bg-emerald-600"}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

interface Usage {
  cpu: { cores: number; load: number }; memory: { total: number; used: number }; disk: { total: number; used: number; free: number };
  uptime: number; database_size: number; folders: { name: string; size: number }[];
  users: { email: string; name: string; storage: number; accounts: number; published: number; scheduled: number }[];
}
interface Machine {
  id: number; hostname: string; plan: string; state: string; cpus: number; memory: number; disk: number; bandwidth: number;
  cpu_avg: number | null; memory_used: number | null; disk_used: number | null; traffic: number;
}

export function ServerUsage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [host, setHost] = useState<{ configured: boolean; machines?: Machine[] } | null>(null);
  const [period, setPeriod] = useState("daily");
  const { message, busy, run } = useAction();
  const load = useCallback(async () => setUsage(await request<Usage>("/api/admin/server")), []);
  useEffect(() => { run(load); }, [run, load]);
  useEffect(() => { run(async () => setHost(await request(`/api/admin/server/hostinger?period=${period}`))); }, [run, period]);

  return (
    <>
      <Notice message={message} />
      {usage && (
        <Card title="This server, right now" hint={`Up for ${Math.floor(usage.uptime / 86400)} days. Shared with your other projects.`}>
          <Meter label="CPU" used={usage.cpu.load} total={usage.cpu.cores} text={`load ${usage.cpu.load} on ${usage.cpu.cores} cores`} />
          <Meter label="Memory" used={usage.memory.used} total={usage.memory.total} text={`${size(usage.memory.used)} of ${size(usage.memory.total)}`} />
          <Meter label="Disk" used={usage.disk.used} total={usage.disk.total} text={`${size(usage.disk.used)} of ${size(usage.disk.total)}, ${size(usage.disk.free)} free`} />
          <p className="text-xs text-zinc-500">Database: {size(usage.database_size)}</p>
          <Button disabled={busy} onClick={() => run(load)}>Refresh</Button>
        </Card>
      )}
      {usage && (
        <Card title="Studio files">
          {usage.folders.map((f) => (
            <div key={f.name} className="flex justify-between text-xs"><span>{f.name}</span><span className="text-zinc-500">{size(f.size)}</span></div>
          ))}
        </Card>
      )}
      {usage && (
        <Card title="Usage by user">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead><tr className="text-zinc-500"><th className="py-1">User</th><th>Storage</th><th>Accounts</th><th>Published</th><th>Scheduled</th></tr></thead>
              <tbody>
                {usage.users.map((u) => (
                  <tr key={u.email} className="border-t border-zinc-200 dark:border-white/10">
                    <td className="py-1">{u.email}</td><td>{size(u.storage)}</td><td>{u.accounts}</td><td>{u.published}</td><td>{u.scheduled}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Card title="Hostinger VPS" hint={host?.configured === false ? "Add a Hostinger API token in Integrations to see your plan and history." : "From the Hostinger API."}>
        {host?.configured && (
          <Select aria-label="Usage period" className={`${inputClass} !w-auto`} value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="daily">Last day</option><option value="weekly">Last week</option><option value="monthly">Last month</option>
          </Select>
        )}
        {host?.machines?.map((m) => (
          <div key={m.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-1">
            <p><b>{m.hostname}</b> · {m.plan} · {m.state}</p>
            <p className="text-zinc-500">{m.cpus} CPU · {size(m.memory * 1024 ** 2)} RAM · {size(m.disk * 1024 ** 2)} disk</p>
            <p>Average CPU {m.cpu_avg ?? "-"}% · memory {size(m.memory_used ?? 0)} · disk {size(m.disk_used ?? 0)} · traffic {size(m.traffic)}</p>
          </div>
        ))}
      </Card>
    </>
  );
}

export function Backups() {
  const [backups, setBackups] = useState<{ name: string; size: number; created: number }[]>([]);
  const [offsite, setOffsite] = useState("");
  const [buckets, setBuckets] = useState<{ id: string; name: string }[]>([]);
  const { message, busy, run } = useAction();
  const load = useCallback(async () => {
    const data = await request<{ backups: { name: string; size: number; created: number }[]; offsite: string }>("/api/admin/backups");
    setBackups(data.backups);
    setOffsite(data.offsite);
    const linked = await request<{ connections: { id: string; name: string; platform: string }[] }>("/api/social/connections");
    setBuckets(linked.connections.filter((c) => c.platform === "s3"));
  }, []);
  useEffect(() => { run(load); }, [run, load]);

  return (
    <Card title="Database backups" hint="A backup is made every day and the last few are kept on this server.">
      <Notice message={message} />
      <Button variant="primary" disabled={busy} onClick={() => run(async () => { await request("/api/admin/backups", "POST"); await load(); }, "Backup created.")}>
        Back up now
      </Button>
      <label className="block text-xs text-zinc-500">Also copy each backup to your own S3 storage (safer: survives a server failure)
        <Select aria-label="Off-site backup storage" className={inputClass} value={offsite} onChange={(e) => run(async () => {
          await request("/api/admin/backups-offsite", "PUT", { connection_id: e.target.value });
          await load();
        }, "Saved.")}>
          <option value="">No off-site copy</option>
          {buckets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
      </label>
      {!buckets.length && <p className="text-[11px] text-zinc-500">Connect S3 compatible storage in Social Hub → Accounts to enable this.</p>}
      {backups.map((b) => (
        <div key={b.name} className="flex flex-wrap justify-between gap-2 text-xs">
          <span>{new Date(b.created * 1000).toLocaleString()} · {size(b.size)}</span>
          <a className="underline" href={`${getApiBase()}/api/admin/backups/${b.name}`} onClick={(e) => {
            e.preventDefault();
            run(async () => {
              const response = await fetch(`${getApiBase()}/api/admin/backups/${b.name}`, { headers: { Authorization: `Bearer ${getToken()}` } });
              if (!response.ok) throw new Error("Download failed");
              const url = URL.createObjectURL(await response.blob());
              Object.assign(document.createElement("a"), { href: url, download: b.name }).click();
              URL.revokeObjectURL(url);
            });
          }}>Download</a>
        </div>
      ))}
    </Card>
  );
}

interface ProviderModels { provider: string; models: string[]; error?: string }

export function LiveModels() {
  const [providers, setProviders] = useState<ProviderModels[] | null>(null);
  const { message, busy, run } = useAction();
  return (
    <Card title="Available models" hint="Asked from each provider right now, so newly released models show up without an update.">
      <Notice message={message} />
      <Button disabled={busy} onClick={() => run(async () => setProviders((await request<{ providers: ProviderModels[] }>("/api/admin/models")).providers))}>
        {busy ? "Loading..." : "Fetch latest models"}
      </Button>
      {providers?.length === 0 && <p className="text-xs text-zinc-500">Add a Gemini or OpenAI key, or sign in to Higgsfield, first.</p>}
      {providers?.map((p) => (
        <details key={p.provider} className="text-xs">
          <summary className="cursor-pointer font-bold capitalize">{p.provider} · {p.models.length} models</summary>
          {p.error && <p className="pt-1 text-rose-500">{p.error}</p>}
          <p className="pt-2 font-mono text-[11px] leading-6 break-words">{p.models.join(", ")}</p>
        </details>
      ))}
    </Card>
  );
}
