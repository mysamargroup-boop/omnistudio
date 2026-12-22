"use client";

import SocialIcon from "@/components/social/SocialIcons";

import React, { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/session";
import MediaPicker from "@/components/hub/MediaPicker";
import { Button, Card, inputClass, Select } from "@/components/hub/ui";
import { Connection, Media, Post, browserZone } from "@/components/hub/types";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATUS: Record<string, string> = {
  published: "text-emerald-600", failed: "text-rose-500", partial: "text-amber-600",
  scheduled: "text-sky-600", draft: "text-zinc-500", publishing: "text-amber-600",
};

type Run = (action: () => Promise<unknown>, success?: string) => Promise<boolean>;

export function Calendar({ posts, onOpen }: { posts: Post[]; onOpen: (post: Post) => void }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const offset = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const move = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));
  const on = (day: number) => posts.filter((p) => {
    const d = new Date(p.scheduled_at);
    return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth() && d.getDate() === day;
  });

  return (
    <Card title={month.toLocaleString(undefined, { month: "long", year: "numeric" })} hint="Click a draft or scheduled post to edit it.">
      <div className="flex gap-2">
        <Button onClick={() => move(-1)}>Previous</Button>
        <Button variant="primary" onClick={()=>setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1))}>Today</Button>
        <Button onClick={() => move(1)}>Next</Button>
      </div>
      <div className="overflow-x-auto">
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {DAYS.map((d) => <div key={d} className="text-[11px] font-bold text-zinc-500 text-center uppercase py-2">{d}</div>)}
          {Array.from({ length: offset }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: days }, (_, i) => (
            <div key={i} className={"min-w-0 min-h-16 sm:min-h-24 rounded-xl border p-1 sm:p-2 space-y-1 transition hover:border-emerald-500 "+(new Date(month.getFullYear(),month.getMonth(),i+1).toDateString()===new Date().toDateString()?"border-emerald-500 bg-emerald-500/10":"border-zinc-200 dark:border-white/10")}>
              <div className="text-xs font-semibold text-center sm:text-left">{i + 1}</div>
              {on(i + 1).map((p) => (
                <button key={p.id} type="button" onClick={() => onOpen(p)} title={`${p.title} (${p.status})`}
                  className={`block w-full text-left truncate rounded-lg py-1 bg-zinc-100 dark:bg-white/[0.06] px-1 text-[10px] cursor-pointer ${STATUS[p.status] ?? ""}`}>
                  {new Date(p.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} {p.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function Queue({ connections, media, run, busy, reloadMedia, onScheduled }: {
  connections: Connection[]; media: Media[]; run: Run; busy: boolean;
  reloadMedia: () => Promise<void>; onScheduled: () => Promise<void>;
}) {
  const [slots, setSlots] = useState<{ weekday: number; time: string }[]>([]);
  const [zone, setZone] = useState(browserZone);
  const [time, setTime] = useState("10:00");
  const [day, setDay] = useState("all");
  const [files, setFiles] = useState<string[]>([]);
  const [targets, setTargets] = useState<string[]>([]);
  const [caption, setCaption] = useState("{filename}");

  const load = useCallback(async () => {
    const data = await request<{ slots: { weekday: number; time: string }[]; tz: string }>("/api/social/queue");
    setSlots(data.slots);
    if (data.tz) setZone(data.tz);
  }, []);
  useEffect(() => { run(load); }, [run, load]);

  const store = (next: typeof slots) => run(async () => {
    await request("/api/social/queue", "PUT", { slots: next, tz: zone });
    await load();
  }, "Posting times saved.");

  const add = () => {
    const days = day === "all" ? [0, 1, 2, 3, 4, 5, 6] : [Number(day)];
    const extra = days.filter((d) => !slots.some((s) => s.weekday === d && s.time === time)).map((weekday) => ({ weekday, time }));
    if (extra.length) store([...slots, ...extra]);
  };
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));

  return (
    <>
      <Card title="Posting times" hint={`Posts added to the queue take the next free time (${zone}).`}>
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Day" className={`${inputClass} !w-auto`} value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="all">Every day</option>
            {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </Select>
          <input aria-label="Time" type="time" className={`${inputClass} !w-auto`} value={time} onChange={(e) => setTime(e.target.value)} />
          <Button variant="primary" disabled={busy} onClick={add}>Add time</Button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
          {DAYS.map((d, i) => (
            <div key={d} className="text-xs space-y-1">
              <b>{d}</b>
              {slots.filter((s) => s.weekday === i).map((s) => (
                <button key={s.time} type="button" title="Remove" disabled={busy}
                  onClick={() => store(slots.filter((x) => !(x.weekday === i && x.time === s.time)))}
                  className="block rounded-lg bg-zinc-100 dark:bg-white/[0.06] px-2 py-1 cursor-pointer">{s.time} ×</button>
              ))}
            </div>
          ))}
        </div>
      </Card>
      <Card title="Bulk schedule" hint="Pick many files; each becomes one post in the next free queue time.">
        <MediaPicker clouds={connections.filter((c) => c.kind === "cloud")} run={run} busy={busy}
          onAdded={async (m) => { await reloadMedia(); setFiles((f) => [...f, m.id]); }} />
        <div className="max-h-48 overflow-y-auto space-y-1">
          {media.filter((m) => !m.mime.startsWith("audio")).map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={files.includes(m.id)} onChange={(e) => setFiles(toggle(files, m.id, e.target.checked))} />
              {m.name}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          {connections.filter((c) => c.kind === "social").map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={targets.includes(c.id)} onChange={(e) => setTargets(toggle(targets, c.id, e.target.checked))} />
              <SocialIcon platform={c.platform} size={24} /><b className="capitalize">{c.platform}</b> {c.name}
            </label>
          ))}
        </div>
        <textarea aria-label="Caption for all selected files" className={inputClass} rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} />
        <p className="text-[11px] text-zinc-500">{"{filename}"} is replaced by each file name.</p>
        <Button variant="primary" disabled={busy || !files.length || !targets.length} onClick={() => run(async () => {
          await request("/api/social/posts/bulk", "POST", { media_ids: files, targets, caption });
          setFiles([]);
          await onScheduled();
        }, "Scheduled.")}>Schedule {files.length || ""} posts</Button>
      </Card>
    </>
  );
}
