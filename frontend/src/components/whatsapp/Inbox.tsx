"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { getApiBase } from "@/lib/api";
import { getToken, request } from "@/lib/session";
import { Button, Card, Notice, inputClass, useAction } from "@/components/hub/ui";
import { cn } from "@/lib/utils";

interface Chat {
  id: string; contact: string; name: string; mode: "ai" | "human"; needs_human: string; unread: number; stopped: boolean; manager: boolean;
  can_reply: boolean; preview: string; last_at: number; lead_name: string; lead_need: string; lead_contact: string;
}
interface Message { id: number; direction: "in" | "out"; author: string; kind: string; body: string; status: string; created_at: number }

const when = (seconds: number) => new Date(seconds * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const AUTHORS: Record<string, string> = { ai: "AI", human: "You", system: "Automatic" };

export function Inbox({ id }: { id: string }) {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [open, setOpen] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const { message, busy, run } = useAction();
  const chat = chats?.find((c) => c.id === open);

  const load = useCallback(async () => setChats((await request<{ chats: Chat[] }>(`/api/whatsapp/numbers/${id}/chats`)).chats), [id]);
  const read = useCallback(async (chatId: string) => setMessages((await request<{ messages: Message[] }>(`/api/whatsapp/chats/${chatId}/messages`)).messages), []);
  useEffect(() => { run(load); }, [run, load]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      load().catch(() => {});
      if (open) read(open).catch(() => {});
    }, 6000);
    return () => clearInterval(timer);
  }, [load, read, open]);

  const show = (chatId: string) => { setOpen(chatId); setMessages([]); run(async () => { await read(chatId); await load(); }); };
  const send = () => run(async () => {
    await request(`/api/whatsapp/chats/${open}/send`, "POST", { text });
    setText("");
    await Promise.all([read(open), load()]);
  });

  return (
    <div className="space-y-3">
      <Notice message={message} />
      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section aria-label="Chats" className={cn("max-h-[70vh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-white/10", open && "hidden lg:block")}>
          {chats?.map((c) => (
            <button key={c.id} type="button" onClick={() => show(c.id)} aria-current={c.id === open || undefined}
              className={cn("block w-full cursor-pointer border-b border-zinc-200 p-3 text-left text-xs last:border-0 dark:border-white/10", c.id === open ? "bg-emerald-500/10" : "hover:bg-zinc-500/5")}>
              <span className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate">{c.name || c.contact}</b>
                {c.unread > 0 && <span className="rounded-full bg-emerald-700 px-2 text-white">{c.unread}</span>}</span>
              <span className="block truncate text-zinc-500">{c.preview}</span>
              <span className="flex flex-wrap gap-2 text-[11px]">
                <span className="text-zinc-500">{when(c.last_at)}</span>
                {c.needs_human && <b className="text-amber-700 dark:text-amber-300">Needs a person</b>}
                {c.manager && <b className="text-blue-600 dark:text-blue-400">Manager</b>}
                {c.lead_need && <b className="text-emerald-700 dark:text-emerald-400">Lead</b>}
              </span>
            </button>
          ))}
          {chats && !chats.length && <p className="p-4 text-xs text-zinc-500">No messages yet. Send one to this number from another phone to test it.</p>}
        </section>
        {chat ? (
          <section aria-label="Conversation" className="flex max-h-[70vh] min-h-96 min-w-0 flex-col rounded-2xl border border-zinc-200 dark:border-white/10">
            <header className="flex flex-wrap items-center gap-2 border-b border-zinc-200 p-3 text-xs dark:border-white/10">
              <Button className="lg:hidden" aria-label="Back to chats" onClick={() => setOpen("")}><ArrowLeft size={14} /></Button>
              <span className="min-w-0 flex-1"><b className="block truncate text-sm">{chat.name || chat.contact}</b><span className="text-zinc-500">{chat.contact}{chat.stopped && " · turned automatic replies off"}</span></span>
              {!chat.manager && <Button disabled={busy} onClick={() => run(async () => { await request(`/api/whatsapp/chats/${chat.id}`, "PATCH", { mode: chat.mode === "ai" ? "human" : "ai" }); await load(); })}>
                {chat.mode === "ai" ? "I'll take over" : "Give back to AI"}</Button>}
              <Button variant="danger" disabled={busy} onClick={() => window.confirm("Delete this chat and everything saved about this person?") &&
                run(async () => { await request(`/api/whatsapp/chats/${chat.id}`, "DELETE"); setOpen(""); await load(); })}>Delete</Button>
            </header>
            {(chat.needs_human || chat.lead_need) && <p className="bg-amber-500/10 px-3 py-2 text-xs">
              {chat.needs_human && <>Needs a person: {chat.needs_human}. </>}{chat.lead_need && <>Lead: {chat.lead_name} {chat.lead_need} {chat.lead_contact}</>}</p>}
            <div className="flex flex-1 flex-col-reverse gap-2 overflow-y-auto p-3">
              {[...messages].reverse().map((m) => (
                <div key={m.id} className={cn("w-fit max-w-[85%] rounded-2xl px-3 py-2 text-xs", m.direction === "in" ? "bg-zinc-500/10" : "ml-auto bg-emerald-700 text-white")}>
                  <p className="whitespace-pre-wrap break-words">{m.kind !== "text" && <i>[{m.kind}] </i>}{m.body}</p>
                  <p className="mt-1 text-[10px] opacity-80">{m.direction === "out" && `${AUTHORS[m.author] ?? m.author} · `}{when(m.created_at)}{m.direction === "out" && m.status && ` · ${m.status}`}</p>
                </div>
              ))}
            </div>
            {chat.can_reply ? (
              <form className="flex gap-2 border-t border-zinc-200 p-3 dark:border-white/10" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(); }}>
                <input aria-label="Reply" className={`${inputClass} min-w-0 flex-1`} maxLength={4000} placeholder="Reply as a person" value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" variant="primary" disabled={busy || !text.trim()}>Send</Button>
              </form>
            ) : <p className="border-t border-zinc-200 p-3 text-xs text-zinc-500 dark:border-white/10">WhatsApp allows replies for 24 hours after the last message. You can answer again when they write.</p>}
          </section>
        ) : <section className="hidden place-items-center rounded-2xl border border-dashed border-zinc-300 text-xs text-zinc-500 lg:grid dark:border-white/15">Choose a chat</section>}
      </div>
    </div>
  );
}

interface Stats { daily: { day: string; received: number; ai: number; human: number }[]; totals: Record<string, number> }

export function Results({ id }: { id: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const { message, busy, run } = useAction();
  useEffect(() => { run(async () => setStats(await request<Stats>(`/api/whatsapp/numbers/${id}/stats`))); }, [run, id]);

  const download = () => run(async () => {
    const reply = await fetch(`${getApiBase()}/api/whatsapp/numbers/${id}/leads.csv`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!reply.ok) throw new Error("The leads could not be downloaded.");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await reply.blob());
    link.download = "whatsapp-leads.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  const max = Math.max(1, ...(stats?.daily.map((d) => d.received) ?? []));
  const t = stats?.totals;

  return (
    <Card title="Last 30 days">
      <Notice message={message} />
      {t && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([["Chats", t.chats], ["Messages received", t.received], ["Answered by AI", t.ai], ["Answered by people", t.human], ["Leads", t.leads],
          ["Waiting for a person", t.waiting], ["Turned replies off", t.stopped]] as const).map(([name, value]) => (
          <div key={name} className="rounded-xl bg-zinc-100 p-3 dark:bg-white/[0.04]"><p className="text-[11px] text-zinc-500">{name}</p><p className="text-lg font-extrabold">{value}</p></div>
        ))}
      </div>}
      {!!stats?.daily.length && <div className="space-y-1">
        <p className="text-xs font-semibold">Messages received per day</p>
        {stats.daily.map((d) => (
          <div key={d.day} className="grid grid-cols-[5rem_1fr_auto] items-center gap-2 text-xs">
            <span>{d.day.slice(5)}</span><span className="h-2.5 rounded-r bg-emerald-600" style={{ width: `${Math.max((d.received / max) * 100, 1)}%` }} />
            <span className="tabular-nums text-zinc-500">{d.received} · AI {d.ai}</span>
          </div>
        ))}
      </div>}
      <Button disabled={busy || !t?.leads} className="inline-flex items-center gap-2" onClick={download}><Download size={14} />Download leads (CSV)</Button>
    </Card>
  );
}
