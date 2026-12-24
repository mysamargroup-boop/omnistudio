"use client";

import SocialIcon from "@/components/social/SocialIcons";
import { useAuth } from "@/context/AuthContext";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { request } from "@/lib/session";
import { useConnect } from "@/components/hub/Workspace";
import PostGrid from "@/components/insights/PostGrid";
import UploadCharts, { ChannelPost, formatName } from "@/components/insights/UploadCharts";
import Spinner from "@/components/ui/Spinner";
import { Button, Card, Notice, inputClass, useAction, Select } from "@/components/hub/ui";
import { Connection, browserZone } from "@/components/hub/types";

interface Group { label: string; posts: number; avg: number }
interface PostStat { type: string; caption: string; likes: number | null; comments: number | null; views?: number; reach?: number; saved?: number; shares?: number; url: string }
interface Report {
  platform: "instagram" | "youtube";
  profile: { username: string; name?: string; bio: string; followers: number | null; following?: number; total_posts: number; total_views?: number; website?: string };
  recommendations: { priority: "high" | "medium" | "low"; title: string; text: string }[];
  posts: ChannelPost[];
  summary: Record<string, number>;
  by_type: Group[]; by_day: Group[]; by_hour: Group[]; caption_length: Group[]; hashtags: Group[];
  top_posts: PostStat[]; weak_posts: PostStat[]; tips: string[];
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

const groups = (list: Group[]) => list.map((g) => ({ label: formatName(g.label), value: g.avg, note: `${g.posts} posts` }));

function Posts({ title, posts }: { title: string; posts: PostStat[] }) {
  if (!posts.length) return null;
  return (
    <Card title={title}>
      {posts.map((p, i) => (
        <div key={i} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-1">
          <p className="line-clamp-2">{p.caption || "(no caption)"}</p>
          <p className="text-zinc-500">
            {formatName(p.type)}{p.likes != null && ` · ${p.likes} likes`}{p.comments != null && ` · ${p.comments} comments`}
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

  const { message, busy, run } = useAction();

  const load = useCallback(async () => {
    const data = await request<{ accounts: Connection[]; public_lookup: boolean }>("/api/insights/accounts");
    setAccounts(data.accounts);
    setPublicLookup(data.public_lookup);
    const requested=new URLSearchParams(location.search).get("account");
    setChoice(c=>c || data.accounts.find(a=>a.id===requested)?.id || data.accounts[0]?.id || "");
  }, []);
  useEffect(() => { run(load); }, [run, load]);

  const {connect,feedback}=useConnect(load);
  const analyse = (body: { connection_id?: string; username?: string }) => {
    setReport(null);
    setAiReport("");
    run(async () => setReport(await request<Report>("/api/insights/instagram", "POST", { ...body, tz: browserZone() })));
  };

  const s = report?.summary;
  const youtube = report?.platform === "youtube";
  const tiles: [string, number | null | undefined][] = report && s ? youtube ? [
    ["Subscribers", report.profile.followers], ["Total views", report.profile.total_views], ["Videos", report.profile.total_posts],
    ["Likes + comments per 100 views", s.engagement_rate], ["Avg views", s.avg_views], ["Avg likes", s.avg_likes],
    ["Avg comments", s.avg_comments], ["Videos per week", s.posts_per_week],
  ] : [
    ["Followers", report.profile.followers], ["Following", report.profile.following], ["Total posts", report.profile.total_posts],
    ["Engagement rate %", s.engagement_rate], ["Avg likes", s.avg_likes], ["Avg comments", s.avg_comments],
    ["Posts per week", s.posts_per_week], ["Avg views", s.avg_views], ["Avg reach", s.avg_reach],
    ["Saves", s.total_saves], ["Shares", s.total_shares], ["Posts analysed", s.posts_analysed],
  ] : [];

  return (
    <div className="space-y-4 max-w-[1480px] w-full mx-auto">
      <div>
        <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Channel analytics</h1>
        <p className="text-xs text-zinc-500">{can("social.publish") && can("social.connect") ? "See what works on your Instagram and YouTube channels, and what to post next." : "Review your available reports."}</p>
      </div>
      <Notice message={message} />
      {feedback}
      <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Your connected account" hint="Instagram: reach, saves, shares and audience (Business or Creator account). YouTube: views, likes and comments.">
        <div className="flex flex-wrap gap-2">
          {accounts.length > 0 && (
            <Select aria-label="Account" className={`${inputClass} !w-auto`} value={choice} onChange={(e) => setChoice(e.target.value)}>
              {accounts.map((a) => <option key={a.id} data-platform={a.platform} value={a.id}>{a.name}</option>)}
            </Select>
          )}
          {choice && <Button variant="primary" disabled={busy} onClick={() => analyse({ connection_id: choice })}>Analyse</Button>}
          {can("social.publish") && can("social.connect") &&
            <Button className="inline-flex items-center gap-2" disabled={busy} onClick={()=>connect("instagram")}><SocialIcon platform="instagram" size={24} />Connect Instagram</Button>}
          {can("social.publish") && can("social.connect") &&
            <Button className="inline-flex items-center gap-2" disabled={busy} onClick={()=>connect("youtube")}><SocialIcon platform="youtube" size={24} />Connect YouTube</Button>}
        </div>
      </Card>
      <Card title="Any public Instagram profile" hint={publicLookup ? "Public data only: followers and the latest posts." : "Not switched on by the admin yet."}>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); analyse({ username }); }}>
          <input aria-label="username" className={`${inputClass} min-w-0 flex-1`} placeholder="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          <Button type="submit" variant="primary" disabled={busy || !publicLookup || !username}>Analyse profile</Button>
        </form>
      </Card>
      </div>
      {busy && <div role="status" className="flex justify-center p-6"><Spinner label="Preparing your analysis…" /></div>}

      {report && (
        <>
          <Card title={<><SocialIcon platform={report.platform} size={26} />{`@${report.profile.username}`}</>} hint={report.profile.name ?? ""}>
            <p className="text-xs whitespace-pre-line">{report.profile.bio}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {tiles.map(([label, value]) => (
                <div key={label} className="rounded-xl bg-zinc-100 dark:bg-white/[0.04] p-3">
                  <p className="text-[11px] text-zinc-500">{label}</p>
                  <p className="text-lg font-extrabold">{value == null ? "Hidden" : value.toLocaleString()}</p>
                </div>
              ))}
            </div>
            {report.account.last_28_days && (
              <p className="text-xs">Last 28 days: {Object.entries(report.account.last_28_days).map(([k, v]) => `${k.replace(/_/g, " ")} ${v ?? "-"}`).join(" · ")}</p>
            )}
            {report.account.note && <p className="text-[11px] text-zinc-500">{report.account.note}</p>}
          </Card>
          <UploadCharts key={report.profile.username} posts={report.posts} youtube={youtube} />
          <Card title="What to do next" hint="Most important first.">
            {report.recommendations.map((r) => (
              <div key={r.title} className="flex items-start gap-3 text-xs">
                <span className={`w-16 shrink-0 rounded-lg py-1 text-center font-bold capitalize ${r.priority === "high" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : r.priority === "medium" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300"}`}>{r.priority}</span>
                <p><b>{r.title}.</b> {r.text}</p>
              </div>
            ))}
            {report.tips.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-semibold">More observations</summary>
              {report.tips.map((t) => <p key={t} className="mt-1">{t}</p>)}</details>}
          </Card>
          <PostGrid posts={report.posts} />
          <Card title="AI report" hint="Written with your own AI key.">
            <div className="flex flex-wrap gap-2">
              <Select aria-label="Report language" className={`${inputClass} !w-auto`} value={language} onChange={(e) => setLanguage(e.target.value)}>
                {["Hinglish", "Hindi", "English"].map((l) => <option key={l}>{l}</option>)}
              </Select>
              <Button variant="primary" disabled={busy} onClick={() => run(async () => {
                setAiReport((await request<{ report: string }>("/api/insights/report", "POST", { report, language })).report);
              })}>Write report</Button>
              <Link href="/account#keys" className="text-xs underline">AI key settings</Link>
            </div>
            {aiReport && <div className="text-xs whitespace-pre-wrap">{aiReport}</div>}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
          <Bars title={youtube ? "Average views by length" : "Average engagement by format"} rows={groups(report.by_type)} />
          <Bars title={youtube ? "Average views by weekday" : "Average engagement by weekday"} rows={groups(report.by_day)} />
          <Bars title="Best hours (your time)" rows={groups(report.by_hour)} />
          {!youtube && <Bars title="Caption length" rows={groups(report.caption_length)} />}
          <Bars title="Hashtags" rows={groups(report.hashtags)} />
          {Object.entries(report.account.audience ?? {}).map(([key, list]) => (
            <Bars key={key} title={`Audience: ${key}`} unit="followers" rows={list} />
          ))}
          <Posts title="Top posts" posts={report.top_posts} />
          <Posts title="Weakest posts" posts={report.weak_posts} />
          </div>
          {can("social.publish") && <p className="text-[11px] text-zinc-500">Plan your next posts in the <Link className="underline" href="/social">Social Hub</Link>.</p>}
        </>
      )}
    </div>
  );
}
