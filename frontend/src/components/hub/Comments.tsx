"use client";

import React, { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/session";
import SocialIcon from "@/components/social/SocialIcons";
import { useConnect } from "@/components/hub/Workspace";
import { Button, Card, Notice, Select, inputClass, useAction } from "@/components/hub/ui";

interface Account { id: string; name: string; status: string; ready: boolean }
interface Rule {
  id: string; conn_id: string; name: string; media_id: string; keywords: string[]; public_replies: string[]; ai_reply: boolean; dm_text: string;
  link: string; follow_gate: boolean; gate_text: string; enabled: boolean; stats: { comments: number; delivered: number; waiting: number; failed: number };
}
interface Recent { username: string; text: string; status: string; note: string; created_at: number; rule: string }
interface Overview { accounts: Account[]; rules: Rule[]; recent: Recent[]; available: boolean }
interface IgPost { id: string; caption: string; type: string; date: string }

const EMPTY = { id: "", conn_id: "", name: "", media_id: "", keywords: "", public_replies: "", ai_reply: false, dm_text: "", link: "", follow_gate: false, gate_text: "" };
const STATUS: Record<string, string> = { delivered: "Message sent", waiting: "Waiting for a follow", replied: "Replied in public", skipped: "Skipped", failed: "Failed", new: "Working" };
const label = "block space-y-1 text-xs font-semibold";

/** Auto reply to Instagram comments, send a private message, and optionally ask for a follow first. */
export default function Comments({ canConnect }: { canConnect: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [posts, setPosts] = useState<IgPost[] | null>(null);
  const { message, busy, run } = useAction();
  const load = useCallback(async () => setData(await request<Overview>("/api/comments")), []);
  useEffect(() => { run(load); }, [run, load]);
  const { connect, feedback } = useConnect(load);

  const ready = data?.accounts.filter((a) => a.ready) ?? [];
  const account = form.conn_id || ready[0]?.id || "";
  const set = (change: Partial<typeof EMPTY>) => setForm({ ...form, ...change });

  const save = () => run(async () => {
    const { id, ...rest } = form;
    const body = { ...rest, conn_id: account, keywords: form.keywords.split(/[,\n]/), public_replies: form.public_replies.split("\n") };
    body.keywords = body.keywords.map((k) => k.trim()).filter(Boolean);
    body.public_replies = body.public_replies.map((r) => r.trim()).filter(Boolean);
    await request(id ? `/api/comments/rules/${id}` : "/api/comments/rules", id ? "PUT" : "POST", body);
    setForm(EMPTY);
    setPosts(null);
    await load();
  }, "Rule saved. It works on new comments from now on.");

  const edit = (r: Rule) => {
    setPosts(null);
    setForm({ id: r.id, conn_id: r.conn_id, name: r.name, media_id: r.media_id, keywords: r.keywords.join(", "), public_replies: r.public_replies.join("\n"),
      ai_reply: r.ai_reply, dm_text: r.dm_text, link: r.link, follow_gate: r.follow_gate, gate_text: r.gate_text });
  };

  return (
    <>
      {feedback}
      <Notice message={message} />
      <Card title={<><SocialIcon platform="instagram" size={26} />Comment automation</>} hint="Someone comments a keyword: they get a public reply and a private message. You can ask for a follow first.">
        {data?.accounts.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="flex-1">{a.name}</span>
            <span className={a.ready ? "text-emerald-700 dark:text-emerald-400" : "text-zinc-500"}>{a.status !== "connected" ? "Connect again" : a.ready ? "Automation on" : "Not switched on"}</span>
          </div>
        ))}
        {data && !data.available && <p className="text-xs text-amber-700 dark:text-amber-300">Instagram Login is not set up on this site yet (Admin, Integrations).</p>}
        {canConnect && data?.available && <div className="space-y-1">
          <Button variant={ready.length ? "secondary" : "primary"} disabled={busy} onClick={() => connect("instagram_auto")}>
            {ready.length ? "Add or renew an account" : "Switch on for an Instagram account"}</Button>
          <p className="text-[11px] text-zinc-500">Instagram asks for one more permission: messages. Business or Creator accounts only, and &quot;Allow access to messages&quot; must be on in Instagram&apos;s settings.</p>
        </div>}
      </Card>

      {ready.length > 0 && <Card title={form.id ? "Edit rule" : "New rule"}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Name<input className={inputClass} maxLength={80} placeholder="Price list" value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <div className={label}>Account
            <Select aria-label="Account" value={account} onChange={(e) => { setPosts(null); set({ conn_id: e.target.value, media_id: "" }); }}>
              {ready.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></div>
          <div className={label}>Which post
            {posts ? <Select aria-label="Which post" value={form.media_id} onChange={(e) => set({ media_id: e.target.value })}>
              <option value="">All posts</option>
              {posts.map((p) => <option key={p.id} value={p.id}>{`${p.date} · ${p.caption.slice(0, 45) || p.type}`}</option>)}
            </Select> : <span className="flex items-center gap-2 font-normal">{form.media_id ? "One post" : "All posts"}
              <Button disabled={busy} onClick={() => run(async () => setPosts((await request<{ posts: IgPost[] }>(`/api/comments/posts/${account}`)).posts))}>Choose one post</Button></span>}
          </div>
          <label className={label}>Keywords, separated by commas (empty = every comment)
            <input className={inputClass} placeholder="price, details, कीमत" value={form.keywords} onChange={(e) => set({ keywords: e.target.value })} /></label>
        </div>
        <label className={label}>Public replies, one per line (one is picked at random)
          <textarea className={inputClass} rows={3} placeholder={"Sent you a message!\nCheck your DM"} value={form.public_replies} onChange={(e) => set({ public_replies: e.target.value })} /></label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.ai_reply} onChange={(e) => set({ ai_reply: e.target.checked })} />Let my AI write the public reply. The lines above are the backup.</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Private message<textarea className={inputClass} rows={3} placeholder="Here is the price list you asked for" value={form.dm_text} onChange={(e) => set({ dm_text: e.target.value })} /></label>
          <label className={label}>Link in the message<input type="url" className={inputClass} placeholder="https://" value={form.link} onChange={(e) => set({ link: e.target.value })} /></label>
        </div>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.follow_gate} onChange={(e) => set({ follow_gate: e.target.checked })} />Follow first: show a card, and send the private message only after a follow</label>
        {form.follow_gate && <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Text on the card<input className={inputClass} maxLength={80} placeholder={'Follow us first to get this. Then tap "I followed".'} value={form.gate_text} onChange={(e) => set({ gate_text: e.target.value })} /></label>
          <div aria-label="Card preview" className="max-w-64 rounded-2xl border border-zinc-200 p-3 text-xs dark:border-white/10">
            <b>{form.gate_text || 'Follow us first to get this. Then tap "I followed".'}</b>
            <p className="text-zinc-500">{ready.find((a) => a.id === account)?.name}</p>
            <p className="mt-2 rounded-lg bg-zinc-500/10 p-1.5 text-center font-semibold">Follow</p>
            <p className="mt-1 rounded-lg bg-zinc-500/10 p-1.5 text-center font-semibold">I followed</p>
          </div>
        </div>}
        <div className="flex gap-2">
          <Button variant="primary" disabled={busy || !form.name.trim()} onClick={save}>Save rule</Button>
          {form.id && <Button onClick={() => { setForm(EMPTY); setPosts(null); }}>Cancel</Button>}
        </div>
      </Card>}

      {!!data?.rules.length && <Card title="Your rules">
        {data.rules.map((r) => (
          <div key={r.id} className="space-y-1 rounded-xl border border-zinc-200 p-3 text-xs dark:border-white/10">
            <div className="flex justify-between gap-2"><b>{r.name}</b><span>{r.enabled ? "On" : "Paused"}</span></div>
            <p className="text-zinc-500">{data.accounts.find((a) => a.id === r.conn_id)?.name} · {r.media_id ? "one post" : "all posts"} · {r.keywords.length ? r.keywords.join(", ") : "every comment"}{r.follow_gate && " · follow first"}</p>
            <p className="text-zinc-500">{r.stats.comments} comments · {r.stats.delivered} messages sent{r.follow_gate && ` · ${r.stats.waiting} waiting for a follow`}{r.stats.failed > 0 && ` · ${r.stats.failed} failed`}</p>
            <div className="flex gap-1">
              <Button onClick={() => edit(r)}>Edit</Button>
              <Button disabled={busy} onClick={() => run(async () => { await request(`/api/comments/rules/${r.id}`, "PATCH", { enabled: !r.enabled }); await load(); })}>{r.enabled ? "Pause" : "Resume"}</Button>
              <Button variant="danger" disabled={busy} onClick={() => window.confirm(`Delete "${r.name}"?`) && run(async () => { await request(`/api/comments/rules/${r.id}`, "DELETE"); await load(); })}>Delete</Button>
            </div>
          </div>
        ))}
      </Card>}

      {!!data?.recent.length && <Card title="Latest comments answered">
        {data.recent.map((e, i) => (
          <div key={i} className="border-b border-zinc-200 pb-2 text-xs last:border-0 dark:border-white/10">
            <p className="flex gap-2"><b>@{e.username || "someone"}</b><span className="min-w-0 flex-1 truncate text-zinc-500">{e.text}</span>
              <span className={e.status === "failed" ? "text-rose-600 dark:text-rose-400" : "text-zinc-600 dark:text-zinc-300"}>{STATUS[e.status] ?? e.status}</span></p>
            {e.note && <p className="text-[11px] text-zinc-500">{e.note}</p>}
          </div>
        ))}
      </Card>}
    </>
  );
}
