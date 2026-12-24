"use client";

import React, { useId, useState } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartColumn, ChartSpline, ChevronDown, Download, MoveRight, TrendingDown, TrendingUp } from "lucide-react";
import { Card } from "@/components/hub/ui";
import { cn } from "@/lib/utils";

// Ported from the Samar app (UploadCharts, ChangeCards, dashboardMetrics) with this app's look.
export interface ChannelPost {
  title: string; kind: string; publishedAt: string; url: string; thumb: string; multiplier: number | null;
  views: number | null; likes: number | null; comments: number | null; interactions: number | null; duration: number | null;
}
type Metric = "views" | "likes" | "comments" | "interactions";
type Row = ChannelPost & { index: number; previous: number | null; change: number | null; direction: "gain" | "loss" | "even" | null };

const FORMATS: Record<string, string> = { REEL: "Reel", VIDEO: "Video", IMAGE: "Photo", CAROUSEL_ALBUM: "Carousel" };
/** Instagram's own word for a format, in plain English. */
export const formatName = (kind: string) => FORMATS[kind] ?? kind;

const compact = (n: number) => new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const num = (n: number | null) => (n == null ? "Hidden" : n.toLocaleString("en-IN"));
const COLORS = ["#059669", "#6366f1", "#d97706", "#db2777", "#71717a"];
const LOOK = { gain: "text-emerald-700 dark:text-emerald-400", loss: "text-rose-600 dark:text-rose-400", even: "text-zinc-500" };

/** Oldest first. A hidden count is never treated as zero, and never bridged. */
export function uploadChanges(posts: (ChannelPost & { index: number })[], metric: Metric): Row[] {
  return posts.map((post, i) => {
    const previous = posts[i - 1]?.[metric] ?? null, value = post[metric];
    const change = previous != null && value != null ? value - previous : null;
    return { ...post, previous, change, direction: change == null ? null : change > 0 ? "gain" : change < 0 ? "loss" : "even" };
  });
}

function Change({ row }: { row: Row }) {
  if (row.change == null || !row.direction) return null;
  return <b className={LOOK[row.direction]}>{row.change > 0 ? "+" : ""}{num(row.change)}</b>;
}

function Detail({ active, payload, metric }: { active?: boolean; payload?: { payload: Row }[]; metric: Metric }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="max-w-52 rounded-xl border border-zinc-200 bg-[var(--bg-secondary)] p-3 text-xs shadow-lg dark:border-white/10">
      <p className="mb-1 line-clamp-2 font-semibold">{row.title || "(no caption)"}</p>
      {row.publishedAt.slice(0, 10)} · {num(row[metric])} {metric}
      {row.direction && <p className="mt-1"><Change row={row} /> vs previous</p>}
    </div>
  );
}

function exportCsv(rows: Row[], metric: Metric) {
  const cell = (value: unknown) => {
    // a caption starting with = + - @ would run as a formula in Excel
    const safe = typeof value === "number" ? String(value) : String(value ?? "").replace(/^\s*[=+\-@]/, (m) => `'${m}`);
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const lines = [["Post", "Published", "Title", metric, `Previous ${metric}`, "Change"],
    ...rows.map((r) => [r.index, r.publishedAt.slice(0, 10), r.title, r[metric], r.previous, r.change])];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\uFEFF", lines.map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  link.download = `omnistudio-${metric}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Changes({ rows, metric }: { rows: Row[]; metric: Metric }) {
  const [filter, setFilter] = useState<Row["direction"]>(null);
  const known = rows.filter((r) => r.direction);
  if (!known.length) return null;
  const items = known.filter((r) => r.direction === filter).sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!) || b.index - a.index);
  return (
    <section aria-label="Change from post to post" className="space-y-3 lg:col-span-3">
      <p className="text-xs text-zinc-500"><b className="capitalize text-zinc-900 dark:text-white">{metric}</b> of each post compared with the one before it. Open a tile for details.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {([["gain", "Higher", TrendingUp], ["loss", "Lower", TrendingDown], ["even", "Unchanged", MoveRight]] as const).map(([key, text, Icon]) => {
          const count = known.filter((r) => r.direction === key).length, share = Math.round((100 * count) / known.length);
          return (
            <button key={key} type="button" aria-expanded={filter === key} onClick={() => setFilter(filter === key ? null : key)}
              className="cursor-pointer space-y-2 rounded-2xl border border-zinc-200 bg-[var(--bg-secondary)] p-4 text-left text-xs hover:border-emerald-500/50 dark:border-white/10">
              <span className="flex items-center gap-2"><Icon size={18} className={LOOK[key]} /><b className="flex-1">{text}</b>
                <strong className="text-lg">{count}</strong><ChevronDown size={14} className={filter === key ? "rotate-180" : ""} /></span>
              <span className="block h-1.5 rounded-full bg-zinc-500/15"><span className={cn("block h-full rounded-full bg-current", LOOK[key])} style={{ width: `${share}%` }} /></span>
              <span className="text-zinc-500">{share}% of {known.length}</span>
            </button>
          );
        })}
      </div>
      {filter && <div className="max-h-72 overflow-y-auto rounded-2xl border border-zinc-200 px-4 py-2 text-xs dark:border-white/10">
        {!items.length && <p className="py-2 text-zinc-500">None in this selection.</p>}
        {items.map((r) => (
          <div key={r.index} className="flex flex-wrap items-center gap-2 border-b border-zinc-200 py-2 last:border-0 dark:border-white/10">
            <span className="min-w-0 flex-1 basis-40"><span className="line-clamp-2 break-words font-semibold">{r.title || "(no caption)"}</span><span className="text-zinc-500">{r.publishedAt.slice(0, 10)}</span></span>
            <span className="flex items-center gap-2 text-zinc-500">{num(r.previous)} <MoveRight size={14} /> {num(r[metric])} <Change row={r} /></span>
          </div>
        ))}
      </div>}
    </section>
  );
}

export default function UploadCharts({ posts, youtube }: { posts: ChannelPost[]; youtube: boolean }) {
  const [metric, setMetric] = useState<Metric>(youtube ? "views" : "interactions");
  const [limit, setLimit] = useState(25);
  const [bars, setBars] = useState(!youtube);
  const [changes, setChanges] = useState(false);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  if (!posts.length) return <Card title="Post performance"><p className="text-xs text-zinc-500">No posts to show yet.</p></Card>;

  const rows = uploadChanges(posts.slice(0, limit).reverse().map((p, i) => ({ ...p, index: i + 1 })), metric);
  const known = rows.filter((r) => r.direction);
  const showChanges = changes && known.length > 0;
  const values = rows.map((r) => r[metric]).filter((v): v is number => v != null).sort((a, b) => a - b);
  const median = values.length ? (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2 : null;
  const total = values.reduce((sum, v) => sum + v, 0);
  const peak = rows.reduce<Row | null>((best, r) => (r[metric] != null && (!best || r[metric]! > best[metric]!) ? r : best), null);
  const rise = known.reduce<Row | null>((best, r) => (r.change! > (best?.change ?? 0) ? r : best), null);
  const drop = known.reduce<Row | null>((best, r) => (r.change! < (best?.change ?? 0) ? r : best), null);

  // A single format always fills the ring, so show likes against comments instead.
  const kinds = [...new Set(rows.map((r) => r.kind))];
  const split = metric === "interactions" && kinds.length === 1;
  const slices = (split ? [["Likes", "likes"], ["Comments", "comments"]] as const : kinds.map((k) => [k, metric] as const)).map(([name, field], i) => ({
    name, color: COLORS[i % COLORS.length],
    value: rows.filter((r) => split || r.kind === name).reduce((sum, r) => sum + (r[field] ?? 0), 0),
  }));
  const ring = slices.map((s, i) => {
    const before = slices.slice(0, i).reduce((sum, x) => sum + x.value, 0);
    return `${s.color} ${(100 * before) / (total || 1)}% ${(100 * (before + s.value)) / (total || 1)}%`;
  }).join(",");

  const control = "inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-200 p-2 text-xs font-semibold hover:bg-zinc-500/10 dark:border-white/10";
  const pill = "cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold capitalize text-zinc-500 aria-pressed:bg-emerald-500/10 aria-pressed:text-emerald-700 dark:aria-pressed:text-emerald-400";
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2">
        <Card title={youtube ? "Video performance" : "Post performance"} hint={showChanges ? "Difference from the post before, oldest to newest" : "Totals so far, oldest to newest"}>
          <div className="flex flex-wrap items-center gap-1">
            {(youtube ? ["views", "likes", "comments"] as const : ["interactions", "likes", "comments"] as const).map((key) =>
              <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)} className={pill}>{key}</button>)}
            {known.length > 0 && <button type="button" aria-pressed={showChanges} onClick={() => setChanges(!changes)} className={pill}>Change</button>}
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <select aria-label="How many posts" className={cn(control, "bg-[var(--bg-secondary)]")} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {[10, 25, 50].map((n) => <option key={n} value={n}>Latest {n}</option>)}
              </select>
              <button type="button" className={control} aria-label={showChanges || bars ? "Show as area" : "Show as bars"} onClick={() => { setChanges(false); setBars(showChanges ? false : !bars); }}>
                {showChanges || bars ? <ChartSpline size={15} /> : <ChartColumn size={15} />}</button>
              <button type="button" className={control} onClick={() => exportCsv(rows, metric)}><Download size={15} />CSV</button>
            </span>
          </div>
          <div className="text-emerald-600">
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={rows} margin={{ left: 0, right: 12, top: 14, bottom: 0 }}>
                <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="#059669" stopOpacity=".35" /><stop offset="1" stopColor="#059669" stopOpacity=".02" /></linearGradient></defs>
                <CartesianGrid vertical={false} stroke="#71717a" strokeOpacity={0.25} strokeDasharray="4 5" />
                <XAxis dataKey="index" tickLine={false} axisLine={false} fontSize={11} stroke="#71717a" />
                <YAxis tickFormatter={(v: number) => (showChanges && v > 0 ? "+" : "") + compact(v)} allowDecimals={false} width={48} tickLine={false} axisLine={false} fontSize={11} stroke="#71717a" />
                <Tooltip content={<Detail metric={metric} />} />
                {showChanges ? <ReferenceLine y={0} stroke="#71717a" /> : median != null && <ReferenceLine y={median} stroke="#71717a" strokeDasharray="5 5" />}
                {showChanges ? <Bar dataKey="change" maxBarSize={34} isAnimationActive={false}
                    shape={(p: { x?: number; y?: number; width?: number; height?: number; payload?: Row }) => {
                      if (!p.payload?.direction) return <g />;
                      const height = p.height ?? 0, y = p.y ?? 0;
                      return <rect x={p.x} width={p.width} y={Math.min(y, y + height)} height={Math.max(2, Math.abs(height))} rx={3}
                        fill={p.payload.direction === "gain" ? "#059669" : p.payload.direction === "loss" ? "#e11d48" : "#71717a"} />;
                    }} />
                  : bars ? <Bar dataKey={metric} fill="#059669" radius={[5, 5, 0, 0]} maxBarSize={34} isAnimationActive={false} />
                  : <Area type="monotone" dataKey={metric} stroke="#059669" strokeWidth={3} fill={`url(#${id})`} dot={rows.length < 20} isAnimationActive={false} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-500">
            {showChanges ? <>
              <span>Biggest rise {rise ? <Change row={rise} /> : "none"}</span><span>Biggest drop {drop ? <Change row={drop} /> : "none"}</span>
            </> : <>
              <span>Average <b>{values.length ? num(Math.round((total / values.length) * 10) / 10) : "Hidden"}</b></span>
              <span>Median <b>{num(median)}</b></span>
              <span title={peak?.title}>Best <b>{peak ? `${num(peak[metric])} on ${peak.publishedAt.slice(0, 10)}` : "Hidden"}</b></span>
            </>}
          </div>
        </Card>
      </div>
      <Card title={split ? "Likes and comments" : youtube ? "By video length" : "By format"} hint={`${rows.length} posts`}>
        <div className="mx-auto grid h-40 w-40 place-items-center rounded-full bg-zinc-500/15" style={{ backgroundImage: total ? `conic-gradient(${ring})` : undefined }}>
          <div className="flex h-28 w-28 flex-col items-center justify-center rounded-full bg-[var(--bg-secondary)] text-xs text-zinc-500">
            <b className="text-xl text-zinc-900 dark:text-white" title={num(total)}>{values.length ? compact(total) : "Hidden"}</b>{metric}</div>
        </div>
        {slices.map((s) => (
          <p key={s.name} className="flex items-center gap-2 text-xs"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            <span className="flex-1">{formatName(s.name)}</span>
            <b>{compact(s.value)}</b><span className="w-10 text-right text-zinc-500">{total ? Math.round((100 * s.value) / total) : 0}%</span></p>
        ))}
      </Card>
      <Changes key={`${metric}${limit}`} rows={rows} metric={metric} />
    </div>
  );
}
