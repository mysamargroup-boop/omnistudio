"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { request } from "@/lib/session";
import SocialIcon from "@/components/social/SocialIcons";
import Agent from "@/components/whatsapp/Agent";
import { Inbox, Results } from "@/components/whatsapp/Inbox";
import { Setup, SignupResult, useSignup } from "@/components/whatsapp/useSignup";
import Spinner from "@/components/ui/Spinner";
import { Button, Card, Notice, PasswordInput, Tabs, inputClass, useAction } from "@/components/hub/ui";
import { Connection } from "@/components/hub/types";

interface WaNumber extends Connection { needs_person: number; unread: number; agent_on: boolean; shared: boolean }
interface Connected { id: string; name: string; needs_pin: boolean; problem: string }

export default function WhatsAppPage() {
  const { isAdmin } = useAuth();
  const [numbers, setNumbers] = useState<WaNumber[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [chosen, setChosen] = useState("");
  const [tab, setTab] = useState<"inbox" | "agent" | "results" | "number">("agent");
  const [manual, setManual] = useState({ waba_id: "", phone_number_id: "", token: "" });
  const [pin, setPin] = useState("");
  const { message, setMessage, busy, run } = useAction();

  const load = useCallback(async () => {
    const data = await request<{ numbers: WaNumber[]; setup: Setup }>("/api/whatsapp/numbers");
    setNumbers(data.numbers);
    setSetup((old) => (old && JSON.stringify(old) === JSON.stringify(data.setup) ? old : data.setup));
  }, []);
  useEffect(() => { run(load); }, [run, load]);

  const added = async (result: Connected) => {
    await load();
    setChosen(result.id);
    setTab(result.needs_pin ? "number" : "agent");
    setMessage({ text: result.needs_pin ? "Almost done: this number has an old two-step PIN. Enter it below." : `${result.name} is connected. Now tell the assistant about the business.`, error: result.needs_pin });
  };
  const link = async (path: string, body: SignupResult | typeof manual) => {
    let result: Connected | undefined;
    await run(async () => { result = await request<Connected>(path, "POST", body); setManual({ waba_id: "", phone_number_id: "", token: "" }); });
    if (result) await added(result);
  };
  const { ready, open } = useSignup(setup, (body) => link("/api/whatsapp/connect", body), (text) => setMessage({ text, error: true }));

  const number = numbers?.find((n) => n.id === chosen) ?? numbers?.[0];

  const waiting = numbers?.reduce((n, x) => n + x.needs_person, 0) ?? 0;
  const unread = numbers?.reduce((n, x) => n + x.unread, 0) ?? 0;
  const connect = setup && (setup.available ? (
    <div className="space-y-3">
      <ol className="grid gap-2 text-xs sm:grid-cols-3">
        {["Choose your Facebook business", "Enter the WhatsApp number", "Type the code Meta sends"].map((t, i) => (
          <li key={t} className="flex items-center gap-2 rounded-xl bg-white/70 p-2.5 dark:bg-white/[0.04]">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">{i + 1}</span>{t}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" className="bg-emerald-700 px-5 py-3 text-sm hover:bg-emerald-600" disabled={busy || !ready} onClick={() => open(false)}>
          {ready ? "Connect a WhatsApp number" : "Loading WhatsApp…"}</Button>
        <Button className="py-3" disabled={busy || !ready} onClick={() => open(true)}>Keep using the WhatsApp Business app too</Button>
      </div>
      <p className="text-xs text-zinc-500">The first button is for a number that is not on any WhatsApp app. The second keeps the phone app working next to OmniStudio.</p>
    </div>
  ) : (
    <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{isAdmin ? <>One-click connect needs your Meta app once: <a className="font-semibold underline" href="/hq">Admin, Integrations, WhatsApp Business</a>.</> : "WhatsApp is not set up on this site yet. Ask your admin."}</p>
  ));

  return (
    <div className="mx-auto w-full max-w-[1480px] space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="relative overflow-hidden rounded-3xl border border-emerald-700/20 bg-gradient-to-br from-emerald-700 via-emerald-800 to-teal-900 p-5 text-white sm:p-7">
        <div aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-wrap items-center gap-5">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/15 backdrop-blur"><SocialIcon platform="whatsapp" size={34} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">WhatsApp</h1>
            <p className="mt-1 max-w-xl text-sm text-emerald-50/90">An AI assistant answers customers with your skills and facts. Managers run posts, comments and chats by sending a message.</p>
          </div>
          {!!numbers?.length && (
            <dl className="grid grid-cols-3 gap-2 text-center">
              {[["Numbers", numbers.length], ["Need a person", waiting], ["Unread", unread]].map(([k, v]) => (
                <div key={k} className="min-w-[84px] rounded-2xl bg-white/10 px-3 py-2 backdrop-blur">
                  <dd className="text-xl font-extrabold">{v}</dd><dt className="text-[11px] text-emerald-50/80">{k}</dt>
                </div>
              ))}
            </dl>
          )}
        </div>
      </header>
      <Notice message={message} />
      {busy && <Spinner size="sm" label="Working…" />}

      {numbers && !numbers.length && (
        <section className="rounded-3xl border border-dashed border-emerald-600/40 bg-emerald-500/[0.04] p-5 sm:p-7">
          <h2 className="text-lg font-bold">Connect your first number</h2>
          <p className="mb-4 mt-1 text-sm text-zinc-600 dark:text-zinc-400">One number for each client keeps their chats, leads and accounts apart. It takes about a minute.</p>
          {connect}
        </section>
      )}

      {!!numbers?.length && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {numbers.map((n) => {
            const ok = n.status === "connected";
            const active = n.id === number?.id;
            return (
              <button key={n.id} type="button" aria-pressed={active} onClick={() => setChosen(n.id)}
                className={`group flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 text-left transition-all ${active ? "border-emerald-600 bg-emerald-500/10 shadow-sm ring-1 ring-emerald-600/30" : "border-zinc-200 bg-white hover:border-emerald-500/50 hover:shadow-sm dark:border-white/10 dark:bg-white/[0.02]"}`}>
                <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-600/10 text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                  {(n.name || "W").slice(0, 1).toUpperCase()}
                  <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white dark:border-zinc-900 ${!ok ? "bg-amber-500" : n.agent_on ? "bg-emerald-500" : "bg-zinc-400"}`} />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-sm">{n.name}</b>
                  <span className={`block truncate text-xs ${ok ? "text-zinc-500" : "text-amber-700 dark:text-amber-300"}`}>
                    {ok ? (n.agent_on ? "AI is answering" : "AI is off") : n.status === "needs_pin" ? "PIN needed" : "Connect again"}</span>
                </span>
                {n.needs_person > 0 && <span title="Waiting for a person" className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">{n.needs_person}</span>}
                {n.unread > 0 && <span title="Unread" className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">{n.unread}</span>}
              </button>
            );
          })}
          {setup?.available && (
            <button type="button" disabled={busy || !ready} onClick={() => open(false)}
              className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-300 p-3.5 text-sm font-semibold text-zinc-600 hover:border-emerald-600 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:text-zinc-300">
              <span className="text-lg leading-none">+</span> Add a number
            </button>
          )}
        </div>
      )}
      {!!numbers?.length && setup && !setup.available && connect}

      {setup?.available && <details className="rounded-2xl border border-zinc-200 p-3 text-xs dark:border-white/10">
        <summary className="cursor-pointer font-semibold">Connect with an access token instead</summary>
        <p className="mt-1 text-zinc-500">For Meta&apos;s test number, or a system user token made in the same Meta app this site uses. To keep the WhatsApp Business app on a number, use <button type="button" className="cursor-pointer underline" disabled={!ready} onClick={() => open(true)}>this connect button</button>.</p>
        <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); link("/api/whatsapp/connect-manual", manual); }}>
          <input aria-label="WhatsApp Business Account ID" className={inputClass} placeholder="WhatsApp Business Account ID" value={manual.waba_id} onChange={(e) => setManual({ ...manual, waba_id: e.target.value })} />
          <input aria-label="Phone number ID" className={inputClass} placeholder="Phone number ID" value={manual.phone_number_id} onChange={(e) => setManual({ ...manual, phone_number_id: e.target.value })} />
          <PasswordInput aria-label="Access token" autoComplete="off" placeholder="Access token" value={manual.token} onChange={(e) => setManual({ ...manual, token: e.target.value })} />
          <Button type="submit" variant="primary" disabled={busy || !manual.waba_id || !manual.phone_number_id || manual.token.length < 20}>Connect</Button>
        </form>
      </details>}

      {number && <>
        <Tabs tabs={[["agent", "Assistant"], ["inbox", `Inbox${number.unread ? ` (${number.unread})` : ""}`], ["results", "Results & leads"], ["number", "Number"]]} active={tab} onChange={setTab} />
        {tab === "agent" && <Agent key={number.id} id={number.id} />}
        {tab === "inbox" && <Inbox key={number.id} id={number.id} />}
        {tab === "results" && <Results key={number.id} id={number.id} />}
        {tab === "number" && <Card title={<><SocialIcon platform="whatsapp" size={24} />{number.name}</>}>
          {number.status === "needs_pin" && <form className="flex flex-wrap items-end gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); run(async () => {
            await request(`/api/whatsapp/numbers/${number.id}/pin`, "POST", { pin }); setPin(""); await load();
          }, "The number is ready."); }}>
            <label className="space-y-1">The number&apos;s 6-digit two-step PIN
              <input className={inputClass} inputMode="numeric" pattern="\d{6}" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} /></label>
            <Button type="submit" variant="primary" disabled={busy || pin.length !== 6}>Activate</Button>
            <p className="w-full text-zinc-500">Forgot it? Turn two-step verification off in WhatsApp Manager, then connect again.</p>
          </form>}
          {isAdmin && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-600/30 bg-emerald-500/5 p-3 text-xs">
            <span className="min-w-0 flex-1">
              <b className="block">{number.shared ? "This is the OmniStudio number for all users" : "Use as the OmniStudio number for all users"}</b>
              Every user links their own WhatsApp to it (Social Hub, Drive videos) and gets their video updates here, each in a separate chat. The customer assistant is switched off on it.
            </span>
            <Button variant={number.shared ? "danger" : "primary"} disabled={busy} onClick={() => run(async () => {
              await request(`/api/whatsapp/numbers/${number.id}/platform`, "PUT", { on: !number.shared }); await load();
            }, number.shared ? "No longer the OmniStudio number." : "This is now the OmniStudio number.")}>{number.shared ? "Stop using it for all users" : "Use for all users"}</Button>
          </div>}
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>Meta bills WhatsApp messages to the number&apos;s owner. Add a payment method in <a className="underline" href="https://business.whatsapp.com/wa/manage/home/" target="_blank" rel="noreferrer">WhatsApp Manager</a>.</li>
            <li>Customers can send STOP to switch automatic replies off, and START to switch them on.</li>
            <li>Voice notes are understood with a Gemini, Groq or OpenAI key.</li>
          </ul>
          <Button variant="danger" disabled={busy} onClick={() => window.confirm(`Disconnect ${number.name}? Its chats, leads and assistant settings are deleted from OmniStudio.`) &&
            run(async () => { await request(`/api/whatsapp/numbers/${number.id}`, "DELETE"); setChosen(""); await load(); }, "Disconnected.")}>Disconnect and delete chats</Button>
        </Card>}
      </>}
    </div>
  );
}
