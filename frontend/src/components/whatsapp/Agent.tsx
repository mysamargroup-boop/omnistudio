"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { request } from "@/lib/session";
import SocialIcon from "@/components/social/SocialIcons";
import { Button, Card, Notice, PasswordInput, Select, inputClass, useAction } from "@/components/hub/ui";
import { Connection } from "@/components/hub/types";
import Skills, { LibrarySkill, Skill, Switch } from "./Skills";

interface AgentView {
  enabled: boolean; business: string; knowledge: string; tone: string; language: string; provider: string; model: string;
  own_key: boolean; account_ids: string[]; daily_limit: number; resume_hours: number; last_error: string;
  instructions: string; skills: Skill[]; manager_skills: Skill[];
  managers: { contact: string; name: string; linked_at: string }[];
}
interface Provider { id: string; label: string; default_model: string; saved: boolean }
interface Line { who: "them" | "us"; text: string; note?: string }

const label = "block space-y-1 text-xs font-semibold";
const EXAMPLE = "Opening hours: Mon-Sat 10 am to 8 pm\nReel editing: Rs 1500 each, 2 days\nBooking: share your name and date, we confirm in 1 hour\nRefunds: only before work starts";
const RULES_EXAMPLE = "Call customers 'ji'.\nAlways mention free delivery above Rs 999.\nNever discuss competitors.";
const TONES = ["friendly", "professional", "warm and polite", "short and to the point", "fun, with emojis"];
const LANGUAGES = ["same language as the customer", "Hinglish", "Hindi", "English"];
const STARTERS = ["Hi", "How much does it cost?", "I want to book for Saturday", "My order is late!"];
// what the page sends back: the view without the read-only fields
const editable = (a: AgentView) => {
  const { managers, own_key, last_error, ...rest } = a;
  void managers; void own_key; void last_error;
  return rest;
};

function Section({ step, title, hint, children }: { step: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.02] sm:p-5">
      <div className="mb-3 flex gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-600/10 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">{step}</span>
        <div>
          <h2 className="text-base font-bold">{title}</h2>
          <p className="text-xs text-zinc-500">{hint}</p>
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Choice({ value, options, onChange, name }: { value: string; options: string[]; onChange: (v: string) => void; name: string }) {
  const custom = !options.includes(value);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={name}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold first-letter:uppercase transition-colors ${value === o ? "border-emerald-600 bg-emerald-600 text-white" : "border-zinc-200 hover:border-emerald-600/60 dark:border-white/10"}`}>
            {o}
          </button>
        ))}
      </div>
      <input aria-label={`${name}, in your words`} className={`${inputClass} text-xs`} maxLength={60} placeholder="Or write your own"
        value={custom ? value : ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export default function Agent({ id }: { id: string }) {
  const [agent, setAgent] = useState<AgentView | null>(null);
  const [saved, setSaved] = useState("");
  const [library, setLibrary] = useState<LibrarySkill[]>([]);
  const [managerLibrary, setManagerLibrary] = useState<LibrarySkill[]>([]);
  const [skillTab, setSkillTab] = useState<"managers" | "customers">("managers");
  const [providers, setProviders] = useState<Provider[]>([]);
  const [accounts, setAccounts] = useState<Connection[]>([]);
  const [own, setOwn] = useState({ provider: "gemini", key: "", model: "" });
  const [link, setLink] = useState<{ code: string; link: string; minutes: number } | null>(null);
  const [chat, setChat] = useState<Line[]>([]);
  const [question, setQuestion] = useState("");
  const [thinking, setThinking] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const { message, setMessage, busy, run } = useAction();
  const base = `/api/whatsapp/numbers/${id}`;

  const show = useCallback((next: AgentView) => { setAgent(next); setSaved(JSON.stringify(editable(next))); }, []);
  const load = useCallback(async () => {
    const data = await request<{ agent: AgentView; library: LibrarySkill[]; manager_library: LibrarySkill[]; providers: Provider[]; accounts: Connection[] }>(`/api/whatsapp/numbers/${id}/agent`);
    show(data.agent);
    setLibrary(data.library);
    setManagerLibrary(data.manager_library);
    setProviders(data.providers);
    setAccounts(data.accounts);
  }, [id, show]);
  useEffect(() => { run(load); }, [run, load]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest" }); }, [chat, thinking]);

  if (!agent) return <Notice message={message} />;
  const set = (change: Partial<AgentView>) => setAgent({ ...agent, ...change });
  const dirty = JSON.stringify(editable(agent)) !== saved;
  const save = (change: Partial<AgentView> = {}) => {
    const broken = [...agent.skills, ...agent.manager_skills].find((s) => !s.name.trim() || !s.steps.trim());
    if (broken) return setMessage({ text: "Every skill needs a name and steps. Fill them in or remove the skill.", error: true });
    return run(async () => {
      const reply = await request<{ agent: AgentView }>(`${base}/agent`, "PUT", { ...editable(agent), ...change });
      show(reply.agent);
    }, "Saved.");
  };
  const usable = agent.own_key || providers.some((p) => p.saved);
  const activeSkills = agent.skills.filter((s) => s.on).length;

  const ask = async (text: string) => {
    if (dirty) setMessage({ text: "The test chat uses saved settings. Save first to try your changes.", error: false });
    const next: Line[] = [...chat, { who: "them", text }];
    setChat(next);
    setQuestion("");
    setThinking(true);
    try {
      const reply = await request<{ reply: string; handoff: boolean; reason: string; skill: string }>(`${base}/try`, "POST",
        { messages: next.slice(-20).map(({ who, text: t }) => ({ who, text: t })) });
      const skill = agent.skills.find((s) => s.id === reply.skill)?.name;
      const notes = [skill && `Skill: ${skill}`, reply.handoff && `Hands over to a person${reply.reason ? `: ${reply.reason}` : ""}`].filter(Boolean);
      setChat([...next, { who: "us", text: reply.reply || "…", note: notes.join(" · ") }]);
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "The test failed.", error: true });
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="space-y-4">
      <Notice message={message} />
      {agent.last_error && <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">The last answer failed: {agent.last_error}</p>}

      <div className={`flex flex-wrap items-center gap-4 rounded-2xl border p-4 sm:p-5 ${agent.enabled ? "border-emerald-600/30 bg-gradient-to-r from-emerald-600/10 to-transparent" : "border-zinc-200 dark:border-white/10"}`}>
        <span className={`relative grid h-11 w-11 place-items-center rounded-full ${agent.enabled ? "bg-emerald-600 text-white" : "bg-zinc-200 text-zinc-500 dark:bg-white/10"}`}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M12 3a7 7 0 0 0-7 7v3l-2 3h18l-2-3v-3a7 7 0 0 0-7-7Z" /><path d="M9.5 19a2.5 2.5 0 0 0 5 0" /></svg>
          {agent.enabled && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-emerald-400 dark:border-zinc-900" />}
        </span>
        <div className="min-w-0 flex-1">
          <b className="block text-base">{agent.enabled ? "The assistant is answering customers" : "The assistant is off"}</b>
          <span className="text-xs text-zinc-500">{agent.enabled ? `${activeSkills} skills on · up to ${agent.daily_limit} answers a day` : "Messages still arrive in the inbox. Fill steps 1 and 2, then switch it on."}</span>
        </div>
        <Switch on={agent.enabled} label="Automatic customer replies" disabled={busy || (!agent.enabled && !usable)} onChange={(on) => save({ enabled: on })} />
      </div>
      {!usable && <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">The assistant needs an AI key. <Link className="font-semibold underline" href="/account#keys">Add yours</Link>, or give this number its own key at the bottom.</p>}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Section step={1} title="About the business" hint="The assistant answers only from what you write here. It never invents prices or dates.">
            <label className={label}>What is this business?
              <input className={inputClass} maxLength={600} placeholder="Wedding photo studio in Pune" value={agent.business} onChange={(e) => set({ business: e.target.value })} />
            </label>
            <label className={label}>Facts it may use: prices, timings, services, address, policies
              <textarea className={inputClass} rows={8} maxLength={20000} placeholder={EXAMPLE} value={agent.knowledge} onChange={(e) => set({ knowledge: e.target.value })} />
              <span className="block text-right font-normal text-zinc-500">{agent.knowledge.length}/20000</span>
            </label>
          </Section>

          <Section step={2} title="Skills" hint="Playbooks the assistant follows step by step. Switch ready-made ones on, edit their steps, or write your own.">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-500/10 p-1" role="tablist">
              {([["managers", "Team & client", agent.manager_skills], ["customers", "Customers", agent.skills]] as const).map(([key, name, list]) => (
                <button key={key} type="button" role="tab" aria-selected={skillTab === key} onClick={() => setSkillTab(key)}
                  className={`cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition-colors ${skillTab === key ? "bg-white text-emerald-800 shadow-sm dark:bg-white/10 dark:text-emerald-300" : "text-zinc-600 dark:text-zinc-300"}`}>
                  {name} <span className="font-normal text-zinc-500">· {list.filter((x) => x.on).length} on</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-zinc-500">{skillTab === "managers"
              ? "For managers who run the accounts by chat: post from Drive, suggest captions, plan the week, reports. Every post still asks for their YES, and they get a message when it is live."
              : "For customers who message the business: greetings, prices, bookings, complaints."}</p>
            {skillTab === "managers"
              ? <Skills key="managers" skills={agent.manager_skills} library={managerLibrary} onChange={(manager_skills) => set({ manager_skills })} />
              : <Skills key="customers" skills={agent.skills} library={library} onChange={(skills) => set({ skills })} />}
          </Section>

          <Section step={3} title="How it should talk" hint="Your house rules apply to every answer. Safety rules always stay on: it never asks for card numbers or OTPs, and never makes up facts.">
            <label className={label}>Your instructions
              <textarea className={inputClass} rows={4} maxLength={4000} placeholder={RULES_EXAMPLE} value={agent.instructions} onChange={(e) => set({ instructions: e.target.value })} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className={label}>Tone<Choice name="Tone" value={agent.tone} options={TONES} onChange={(tone) => set({ tone })} /></div>
              <div className={label}>Language<Choice name="Language" value={agent.language} options={LANGUAGES} onChange={(language) => set({ language })} /></div>
              <label className={label}>AI answers per day, at most
                <input type="number" min={1} max={5000} className={inputClass} value={agent.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} />
              </label>
              <label className={label}>After a person replies, stay quiet for (hours; 0 = until handed back)
                <input type="number" min={0} max={168} className={inputClass} value={agent.resume_hours} onChange={(e) => set({ resume_hours: Number(e.target.value) })} />
              </label>
            </div>
          </Section>
        </div>

        <aside className="lg:sticky lg:top-4">
          <div className="overflow-hidden rounded-[28px] border border-zinc-200 bg-white shadow-sm dark:border-white/10 dark:bg-zinc-950">
            <div className="flex items-center gap-3 bg-emerald-800 px-4 py-3 text-white">
              <SocialIcon platform="whatsapp" size={28} />
              <div className="min-w-0 flex-1">
                <b className="block truncate text-sm">{agent.business || "Your business"}</b>
                <span className="text-[11px] text-emerald-100">{thinking ? "typing…" : "Test chat · nothing is sent on WhatsApp"}</span>
              </div>
            </div>
            <div className="h-[420px] space-y-2 overflow-y-auto bg-[#efeae2] p-3 dark:bg-[#0b141a]" aria-live="polite">
              {!chat.length && (
                <div className="space-y-2 pt-6 text-center">
                  <p className="mx-auto w-fit rounded-lg bg-white/80 px-3 py-1.5 text-[11px] text-zinc-600 dark:bg-white/10 dark:text-zinc-300">Ask what a customer would ask</p>
                  <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                    {STARTERS.map((s) => <button key={s} type="button" disabled={!usable} onClick={() => ask(s)}
                      className="cursor-pointer rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow-sm hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/10 dark:text-emerald-300">{s}</button>)}
                  </div>
                </div>
              )}
              {chat.map((line, i) => (
                <div key={i} className={`flex flex-col ${line.who === "us" ? "items-start" : "items-end"}`}>
                  <p className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-[13px] shadow-sm ${line.who === "them" ? "rounded-tr-sm bg-[#d9fdd3] text-zinc-900 dark:bg-[#005c4b] dark:text-white" : "rounded-tl-sm bg-white text-zinc-900 dark:bg-[#202c33] dark:text-zinc-100"}`}>{line.text}</p>
                  {line.note && <span className="mt-0.5 rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-white/10 dark:text-emerald-300">{line.note}</span>}
                </div>
              ))}
              {thinking && <p className="w-fit rounded-xl rounded-tl-sm bg-white px-3 py-2 text-[13px] tracking-widest text-zinc-400 shadow-sm dark:bg-[#202c33]">•••</p>}
              <div ref={bottom} />
            </div>
            <form className="flex gap-2 border-t border-zinc-200 p-2 dark:border-white/10" onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask(question.trim()); }}>
              <input aria-label="Ask as a customer" className={`${inputClass} min-w-0 flex-1 !rounded-full`} placeholder="Type a message" value={question} onChange={(e) => setQuestion(e.target.value)} />
              <button type="submit" aria-label="Send" disabled={thinking || !question.trim() || !usable}
                className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-emerald-600 text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M3 20.5 21 12 3 3.5v6.6L15 12 3 13.9z" /></svg>
              </button>
            </form>
          </div>
          {chat.length > 0 && <button type="button" className="mt-2 w-full cursor-pointer text-center text-xs text-zinc-500 hover:underline" onClick={() => setChat([])}>Start a new test chat</button>}
        </aside>
      </div>

      {dirty && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-600/30 bg-white/95 p-3 shadow-lg backdrop-blur dark:bg-zinc-900/95">
          <span className="flex-1 text-xs font-semibold">You have unsaved changes</span>
          <Button disabled={busy} onClick={() => run(load)}>Undo</Button>
          <Button variant="primary" disabled={busy} onClick={() => save()}>Save changes</Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Card title="Managers" hint="People who may run things by chatting with this number: post from Drive, get caption ideas, schedule, check results, answer customers. Every change asks for a YES first, and they hear back when a post is live.">
          {agent.managers.map((m) => (
            <div key={m.contact} className="flex items-center gap-3 rounded-xl border border-zinc-200 p-2.5 text-xs dark:border-white/10">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-emerald-600/10 font-bold text-emerald-700 dark:text-emerald-400">{(m.name || "M").slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0 flex-1"><b className="block truncate">{m.name || "Manager"}</b><span className="text-zinc-500">+{m.contact}</span></span>
              <Button variant="danger" disabled={busy} onClick={() => run(async () => { await request(`${base}/managers/${encodeURIComponent(m.contact)}`, "DELETE"); await load(); }, "Removed.")}>Remove</Button>
            </div>
          ))}
          {!agent.managers.length && <p className="text-xs text-zinc-500">Nobody yet. Add yourself or your client.</p>}
          {link && <div className="space-y-2 rounded-xl bg-emerald-500/10 p-3 text-xs">
            <p>Within {link.minutes} minutes, send <code className="select-all font-bold">{link.code}</code> to this number from the manager&apos;s WhatsApp. The code works once.</p>
            <div className="flex flex-wrap gap-2">
              {link.link && <a className="rounded-xl bg-emerald-700 px-3.5 py-2 font-bold text-white" href={link.link} target="_blank" rel="noreferrer">Open WhatsApp</a>}
              <Button onClick={() => run(() => navigator.clipboard.writeText(link.link || link.code), "Copied. Send it to the manager.")}>Copy link</Button>
              <Button onClick={() => run(load)}>I sent it</Button>
            </div>
          </div>}
          <Button disabled={busy} onClick={() => run(async () => setLink(await request(`${base}/link-code`, "POST")))}>Add a manager</Button>
          <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-white/10">
            <p className="text-xs font-semibold">Accounts and drives these managers can use</p>
            <div className="flex flex-wrap gap-2">
              {accounts.map((c) => (
                <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs ${agent.account_ids.includes(c.id) ? "border-emerald-600/50 bg-emerald-500/5" : "border-zinc-200 dark:border-white/10"}`}>
                  <input type="checkbox" className="accent-emerald-600" checked={agent.account_ids.includes(c.id)}
                    onChange={(e) => set({ account_ids: e.target.checked ? [...agent.account_ids, c.id] : agent.account_ids.filter((x) => x !== c.id) })} />
                  <SocialIcon platform={c.platform} size={20} />{c.name}
                </label>
              ))}
              {!accounts.length && <p className="text-xs text-zinc-500">Connect social accounts and a Drive in the <Link className="underline" href="/social">Social Hub</Link> first.</p>}
            </div>
            <p className="text-[11px] text-zinc-500">Tick only this client&apos;s accounts and Drive. Managers never see the others. Save with the bar that appears.</p>
          </div>
        </Card>

        <Card title="AI for this number" hint="By default your own saved AI answers. A client can also bring their own key, so they pay for their own usage.">
          {agent.own_key ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-xs">
              <span className="flex-1">Uses its own key: <b>{providers.find((p) => p.id === agent.provider)?.label}</b>{agent.model && ` · ${agent.model}`}</span>
              <Button variant="danger" disabled={busy} onClick={() => run(async () => { await request(`${base}/key`, "DELETE"); await load(); }, "Key removed.")}>Remove key</Button>
            </div>
          ) : <>
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="AI for this number" className={`${inputClass} !w-auto`} value={agent.provider} onChange={(e) => save({ provider: e.target.value, model: "" })}>
                <option value="">My default AI</option>
                {providers.filter((p) => p.saved).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </Select>
              <Link href="/account#keys" className="text-xs underline">Manage my keys</Link>
            </div>
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold">Use a separate key for this number</summary>
              <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(async () => {
                await request(`${base}/key`, "PUT", own); setOwn({ ...own, key: "", model: "" }); await load();
              }, "Key checked and saved."); }}>
                <Select aria-label="Provider" value={own.provider} onChange={(e) => setOwn({ ...own, provider: e.target.value })}>
                  {providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </Select>
                <PasswordInput aria-label="API key" autoComplete="off" placeholder="API key" value={own.key} onChange={(e) => setOwn({ ...own, key: e.target.value })} />
                <input aria-label="Model" className={inputClass} placeholder={`Model (default ${providers.find((p) => p.id === own.provider)?.default_model ?? ""})`} value={own.model} onChange={(e) => setOwn({ ...own, model: e.target.value })} />
                <Button type="submit" variant="primary" disabled={busy || own.key.length < 10}>Test and save</Button>
              </form>
            </details>
          </>}
        </Card>
      </div>
    </div>
  );
}
