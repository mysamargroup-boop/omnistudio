"use client";

import React, { useState } from "react";
import { getApiBase } from "@/lib/api";
import { getToken } from "@/lib/session";
import { Button, Card } from "@/components/hub/ui";
import { ChannelPost, formatName } from "./UploadCharts";

const picture = (url: string) => `${getApiBase()}/api/insights/thumb?url=${encodeURIComponent(url)}&access_token=${encodeURIComponent(getToken() ?? "")}`;
const show = (n: number | null, word: string) => (n == null ? null : `${n.toLocaleString("en-IN")} ${word}`);

/** Every analysed post with its picture and how it did against this channel's usual result. */
export default function PostGrid({ posts }: { posts: ChannelPost[] }) {
  const [best, setBest] = useState(false);
  const [all, setAll] = useState(false);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  if (!posts.length) return null;
  const sorted = best ? [...posts].sort((a, b) => (b.multiplier ?? 0) - (a.multiplier ?? 0)) : posts;
  return (
    <Card title="All posts" hint="The badge compares a post with your usual result: 2x means twice as good.">
      <div className="flex gap-2">
        <Button aria-pressed={!best} className={best ? "" : "bg-emerald-500/10"} onClick={() => setBest(false)}>Newest</Button>
        <Button aria-pressed={best} className={best ? "bg-emerald-500/10" : ""} onClick={() => setBest(true)}>Best first</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {sorted.slice(0, all ? undefined : 12).map((p) => (
          <a key={p.url || p.publishedAt} href={p.url || undefined} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-zinc-200 text-xs hover:border-emerald-500 dark:border-white/10">
            <span className="relative block aspect-square bg-zinc-500/10">
              {p.thumb && !broken[p.thumb]
                // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived addresses cannot go through the image optimiser
                ? <img src={picture(p.thumb)} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken((b) => ({ ...b, [p.thumb]: true }))} />
                : <span className="grid h-full place-items-center p-2 text-center text-zinc-500">{formatName(p.kind)}</span>}
              {p.multiplier != null && <b className={`absolute left-2 top-2 rounded-lg px-1.5 py-0.5 text-white ${p.multiplier >= 1 ? "bg-emerald-700" : "bg-zinc-700"}`}>{p.multiplier}x</b>}
            </span>
            <span className="block space-y-1 p-2">
              <span className="line-clamp-2">{p.title || "(no caption)"}</span>
              <span className="block text-zinc-500">{[show(p.views, "views"), show(p.likes, "likes"), show(p.comments, "comments")].filter(Boolean).join(" · ")}</span>
            </span>
          </a>
        ))}
      </div>
      {posts.length > 12 && <Button onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${posts.length}`}</Button>}
    </Card>
  );
}
