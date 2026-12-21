"use client";

import SocialIcon from "@/components/social/SocialIcons";
import { useAuth } from "@/context/AuthContext";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { request } from "@/lib/session";
import AiKeys from "@/components/hub/AiKeys";
import { Button, Card, Notice, inputClass, useAction, Select } from "@/components/hub/ui";
import { Connection, browserZone } from "@/components/hub/types";

interface Group { label: string; posts: number; avg: number }
interface PostStat { type: string; caption: string; likes: number; comments: number; views?: number; reach?: number; saved?: number; shares?: number; url: string }
interface Report {
  profile: { username: string; name?: string; bio: string; followers: number; following: number; total_posts: number; website?: string };
  summary: Record<string, number>;
  by_type: Group[]; by_day: Group[]; by_hour: Group[]; caption_length: Group[]; hashtags: Group[];
  top_posts: PostStat[]; weak_posts: PostStat[]; tips: string[];
  timeline: { date: string; engagement: number }[];
  account: { last_28_days?: Record<string, number>; audience?: Record<string, { label: string; value: number }[]>; note?: string };
}

/** One measure, one hue; every bar carries its value as text. */
function Bars({ title, rows, unit = "avg" }: { title: string; rows: { label: string; value: number; note?: string }[]; unit?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  if (!rows.length) return null;
  return (
    <Card title={title}>
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-2 text-xs" title={`${r.label}: ${r.value} ${unit} ${r.note ?? ""}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 rounded-r bg-emerald-600" style={{ width: `${Math.max((r.value / max) * 100, 1)}%` }} />
          <span className="text-zinc-500 tabular-nums">{r.value.toLocaleString()}{r.note ? ` · ${r.note}` : ""}</span>
        </div>
      ))}
    </Card>
  );
}

const groups = (list: Group[]) => list.map((g) => ({ label: g.label, value: g.avg, note: `${g.posts} posts` }));

function Posts({ title, posts }: { title: string; posts: PostStat[] }) {
  if (!posts.length) return null;
  return (
    <Card title={title}>
      {posts.map((p, i) => (
        <div key={i} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-1">
          <p className="line-clamp-2">{p.caption || "(no caption)"}</p>
          <p className="text-zinc-500">
            {p.type} · {p.likes} likes · {p.comments} comments
            {p.views != null && ` · ${p.views} views`}{p.reach != null && ` · ${p.reach} reach`}
            {p.saved != null && ` · ${p.saved} saves`}{p.shares != null && ` · ${p.shares} shares`}
            {p.url && <> · <a className="underline" href={p.url} target="_blank" rel="noreferrer">open</a></>}
          </p>
        </div>
      ))}
    </Card>
  );
}

export default function InsightsPage() {
  const { can } = useAuth();
  const [accounts, setAccounts] = useState<Connection[]>([]);
  const [publicLookup, setPublicLookup] = useState(false);
  const [choice, setChoice] = useState("");
  const [username, setUsername] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [aiReport, setAiReport] = useState("");
  const [language, setLanguage] = useState("Hinglish");
  const [showKeys, setShowKeys] = useState(false);
  const { message, setMessage, busy, run } = useAction();

  const load = useCallback(async () => {
    const data = await request<{ accounts: Connection[]; public_lookup: boolean }>("/api/insights/accounts");
    setAccounts(data.accounts);
    setPublicLookup(data.public_lookup);
    setChoice((c) => c || data.accounts[0]?.id || "");
  }, []);
  useEffect(() => { run(load); }, [run, load]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin && !event.origin.endsWith("flairloop.com")) return;
      if (event.data?.source !== "omnistudio-oauth") return;
      setMessage({ text: event.data.message, error: !event.data.ok });
      load();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [load, setMessage]);

  const connect = () => {
    const popup = window.open("about:blank", "omnistudio-connect", "width=600,height=720");
    run(async () => {
      try {
        const data = await request<{ url: string }>("/api/social/connect/instagram", "POST");
        if (!popup) throw new Error("Please allow popups for this site and try again.");
        popup.location.href = data.url;
      } catch (err) {
        popup?.close();
        throw err;
      }
    });
  };

  const analyse = (body: { connection_id?: string; username?: string }) => {
    setReport(null);
    setAiReport("");
    run(async () => setReport(await request<Report>("/api/insights/instagram", "POST", { ...body, tz: browserZone() })));
  };

  const s = report?.summary;
  const tiles: [string, number | undefined][] = report && s ? [
    ["Followers", report.profile.followers], ["Following", report.profile.following], ["Total posts", report.profile.total_posts],
    ["Engagement rate %", s.engagement_rate], ["Avg likes", s.avg_likes], ["Avg comments", s.avg_comments],
    ["Posts per week", s.posts_per_week], ["Avg views", s.avg_views], ["Avg reach", s.avg_reach],
    ["Saves", s.total_saves], ["Shares", s.total_shares], ["Posts analysed", s.posts_analysed],
  ] : [];

  return (
    <div className="space-y-4 max-w-4xl w-full mx-auto">
      <div>
        <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Instagram analysis</h1>
        <p className="text-xs text-zinc-500">{can("social.publish") && can("social.connect") ? "Connect an Instagram professional account to review its performance." : "Review your available Instagram reports."}</p>
      </div>
      <Notice message={message} />
      <Card title="Your connected account" hint="Full data: reach, saves, shares and audience. Needs a Business or Creator account linked to a Facebook Page.">
        <div className="flex flex-wrap gap-2">
          {accounts.length > 0 && (
            <Select aria-label="Instagram account" className={`${inputClass} !w-auto`} value={choice} onChange={(e) => setChoice(e.target.value)}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          )}
          {choice && <Button variant="primary" disabled={busy} onClick={() => analyse({ connection_id: choice })}>Analyse</Button>}
          {can("social.publish") && can("social.connect") &&
            <Button className="inline-flex items-center gap-2" disabled={busy} onClick={connect}><SocialIcon platform="instagram" size={24} />Connect Instagram</Button>}
        </div>
      </Card>
      <Card title="Any public profile" hint={publicLookup ? "Public data only: followers and the latest posts." : "Not switched on by the admin yet."}>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); analyse({ username }); }}>
          <input aria-label="username" className={`${inputClass} !w-64`} placeholder="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          <Button type="submit" variant="primary" disabled={busy || !publicLookup || !username}>Analyse profile</Button>
        </form>
      </Card>
      {busy && <p className="text-xs text-zinc-500">Working, this can take a minute...</p>}

      {report && (
        <>
          <Card title={`@${report.profile.username}`} hint={report.profile.name ?? ""}>
            <p className="text-xs whitespace-pre-line">{report.profile.bio}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {tiles.map(([label, value]) => (
                <div key={label} className="rounded-xl bg-zinc-100 dark:bg-white/[0.04] p-3">
                  <p className="text-[11px] text-zinc-500">{label}</p>
                  <p className="text-lg font-extrabold">{(value ?? 0).toLocaleString()}</p>
                </div>
              ))}
            </div>
            {report.account.last_28_days && (
              <p className="text-xs">Last 28 days: {Object.entries(report.account.last_28_days).map(([k, v]) => `${k.replace(/_/g, " ")} ${v ?? "-"}`).join(" · ")}</p>
            )}
            {report.account.note && <p className="text-[11px] text-zinc-500">{report.account.note}</p>}
          </Card>
          <Card title="What to do">
            {report.tips.map((t, i) => <p key={i} className="text-xs">• {t}</p>)}
          </Card>
          <Card title="AI report" hint="Written with your own AI key.">
            <div className="flex flex-wrap gap-2">
              <Select aria-label="Report language" className={`${inputClass} !w-auto`} value={language} onChange={(e) => setLanguage(e.target.value)}>
                {["Hinglish", "Hindi", "English"].map((l) => <option key={l}>{l}</option>)}
              </Select>
              <Button variant="primary" disabled={busy} onClick={() => run(async () => {
                setAiReport((await request<{ report: string }>("/api/insights/report", "POST", { report, language })).report);
              })}>Write report</Button>
              <Button onClick={() => setShowKeys(!showKeys)}>AI keys</Button>
            </div>
            {aiReport && <div className="text-xs whitespace-pre-wrap">{aiReport}</div>}
          </Card>
          {showKeys && <AiKeys />}
          <Bars title="Engagement by post (oldest to newest)" unit="likes + comments"
            rows={report.timeline.map((t, i) => ({ label: `${t.date}${report.timeline.findIndex((x) => x.date === t.date) === i ? "" : ` (${i})`}`, value: t.engagement }))} />
          <Bars title="Average engagement by format" rows={groups(report.by_type)} />
          <Bars title="Average engagement by weekday" rows={groups(report.by_day)} />
          <Bars title="Best hours (your time)" rows={groups(report.by_hour)} />
          <Bars title="Caption length" rows={groups(report.caption_length)} />
          <Bars title="Hashtags" rows={groups(report.hashtags)} />
          {Object.entries(report.account.audience ?? {}).map(([key, list]) => (
            <Bars key={key} title={`Audience: ${key}`} unit="followers" rows={list} />
          ))}
          <Posts title="Top posts" posts={report.top_posts} />
          <Posts title="Weakest posts" posts={report.weak_posts} />
          {can("social.publish") && <p className="text-[11px] text-zinc-500">Plan your next posts in the <Link className="underline" href="/social">Social Hub</Link>.</p>}
        </>
      )}
    </div>
  );
}
