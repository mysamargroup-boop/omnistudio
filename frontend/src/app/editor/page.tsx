"use client";

import Spinner from "@/components/ui/Spinner";
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { request } from "@/lib/session";
import MediaPicker from "@/components/hub/MediaPicker";
import { Button, Card, Notice, inputClass, useAction, Select } from "@/components/hub/ui";
import { Connection, Media, fileUrl } from "@/components/hub/types";

interface Job { id: string; status: string; result_media_id: string | null; error: string | null; created_at: string }

const START = {
  name: "edited", trim_start: 0, trim_end: 0, aspect: "9:16", fit: "blur", speed: 1, mute: false, volume: 1,
  music_volume: 0.4, text: "", text_position: "bottom", fade: false,
};

export default function EditorPage() {
  const [media, setMedia] = useState<Media[]>([]);
  const [clouds, setClouds] = useState<Connection[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [clips, setClips] = useState<string[]>([]);
  const [music, setMusic] = useState("");
  const [opts, setOpts] = useState(START);
  const { message, busy, run } = useAction();

  const loadMedia = useCallback(async () => setMedia((await request<{ media: Media[] }>("/api/social/media")).media), []);
  const loadJobs = useCallback(async () => setJobs((await request<{ jobs: Job[] }>("/api/editor/jobs")).jobs), []);

  useEffect(() => {
    run(async () => {
      await Promise.all([loadMedia(), loadJobs()]);
      const data = await request<{ connections: Connection[] }>("/api/social/connections");
      setClouds(data.connections.filter((c) => c.kind === "cloud"));
    });
  }, [run, loadMedia, loadJobs]);

  const working = jobs.some((j) => j.status === "running");
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(async () => { await loadJobs(); await loadMedia(); }, 3000);
    return () => clearInterval(timer);
  }, [working, loadJobs, loadMedia]);

  const set = (patch: Partial<typeof START>) => setOpts((o) => ({ ...o, ...patch }));
  const visual = media.filter((m) => !m.mime.startsWith("audio"));
  const names = Object.fromEntries(media.map((m) => [m.id, m.name]));
  const first = media.find((m) => m.id === clips[0]);

  const select = (label: string, key: "aspect" | "fit" | "text_position", choices: [string, string][]) => (
    <label className="text-xs text-zinc-500">{label}
      <Select aria-label={label} className={inputClass} value={opts[key]} onChange={(e) => set({ [key]: e.target.value })}>
        {choices.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </Select>
    </label>
  );
  const number = (label: string, key: "trim_start" | "trim_end" | "speed" | "volume" | "music_volume", min: number, max: number, step: number) => (
    <label className="text-xs text-zinc-500">{label}
      <input aria-label={label} type="number" className={inputClass} min={min} max={max} step={step} value={opts[key]}
        onChange={(e) => set({ [key]: Number(e.target.value) })} />
    </label>
  );

  return (
    <div className="space-y-4 max-w-[1480px] w-full mx-auto">
      <div>
        <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Video Editor</h1>
        <p className="text-xs text-zinc-500">Trim, resize, join, add text and music. Then post it from the Social Hub.</p>
      </div>
      <Notice message={message} />
      {(busy||working) && <Spinner label={working?"Rendering your video…":"Working…"}/>}
      <div className="grid items-start gap-4 lg:grid-cols-3 [&>section]:min-w-0">
      <Card title="1. Clips" hint="Tick them in the order they should play. Photos show for 3 seconds.">
        <MediaPicker clouds={clouds} run={run} busy={busy} onAdded={async () => { await loadMedia(); }} />
        <div className="max-h-56 overflow-y-auto space-y-1">
          {visual.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={clips.includes(m.id)}
                onChange={(e) => setClips(e.target.checked ? [...clips, m.id] : clips.filter((c) => c !== m.id))} />
              {clips.includes(m.id) && <b>{clips.indexOf(m.id) + 1}.</b>} {m.name}
            </label>
          ))}
          {!visual.length && <p className="text-xs text-zinc-500">Upload a video or photo to start.</p>}
        </div>
        {first && (first.mime.startsWith("video")
          ? <video src={fileUrl(first.id)} controls className="max-h-64 rounded-xl" />
          : <img src={fileUrl(first.id)} alt={first.name} className="max-h-64 rounded-xl" />)}
      </Card>
      <Card title="2. Edit">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {select("Shape", "aspect", [["9:16", "9:16 Reel / Short"], ["1:1", "1:1 Square"], ["4:5", "4:5 Feed"], ["16:9", "16:9 YouTube"], ["original", "Keep original"]])}
          {select("Fill", "fit", [["blur", "Blurred edges"], ["crop", "Crop to fill"], ["black", "Black bars"]])}
          {number("Speed", "speed", 0.5, 2, 0.25)}
          {clips.length === 1 && number("Trim: start at (sec)", "trim_start", 0, 900, 0.5)}
          {clips.length === 1 && number("Trim: end at (sec, 0 = full)", "trim_end", 0, 900, 0.5)}
          {number("Original volume", "volume", 0, 2, 0.1)}
        </div>
        <div className="flex flex-wrap gap-4 text-xs">
          <label className="flex items-center gap-2"><input type="checkbox" checked={opts.mute} onChange={(e) => set({ mute: e.target.checked })} />Mute original sound</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={opts.fade} onChange={(e) => set({ fade: e.target.checked })} />Fade in and out</label>
        </div>
        <label className="text-xs text-zinc-500">Music (upload an MP3 / M4A / WAV above)
          <Select aria-label="Background music" className={inputClass} value={music} onChange={(e) => setMusic(e.target.value)}>
            <option value="">No music</option>
            {media.filter((m) => m.mime.startsWith("audio")).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </label>
        {music && number("Music volume", "music_volume", 0, 2, 0.1)}
        <input aria-label="Text on the video (optional)" className={inputClass} placeholder="Text on the video (optional)" maxLength={200} value={opts.text}
          onChange={(e) => set({ text: e.target.value })} />
        {opts.text && select("Text position", "text_position", [["bottom", "Bottom"], ["center", "Middle"], ["top", "Top"]])}
        <input aria-label="File name" className={inputClass} placeholder="File name" maxLength={60} value={opts.name} onChange={(e) => set({ name: e.target.value })} />
        <Button variant="primary" disabled={busy || working || !clips.length} onClick={() => run(async () => {
          await request("/api/editor/jobs", "POST", { ...opts, media_ids: clips, music_id: music || null });
          await loadJobs();
        }, "Editing started. Check Results when ready.")}>{working ? "Working..." : "Create video"}</Button>
      </Card>
      <Card title="Results">
        {jobs.map((j) => (
          <div key={j.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-2">
            <p><b>{j.status === "done" ? names[j.result_media_id ?? ""] ?? "file deleted" : j.status}</b>
              {j.error && <span className="text-rose-500"> {j.error}</span>}</p>
            {j.result_media_id && names[j.result_media_id] && (
              <>
                <video src={fileUrl(j.result_media_id)} controls preload="none" className="max-h-72 rounded-xl" />
                <p><a className="underline" href={fileUrl(j.result_media_id)} download>Download</a>{" · "}
                  <Link className="underline" href="/social">Post it from the Social Hub</Link></p>
              </>
            )}
          </div>
        ))}
        {!jobs.length && <p className="text-xs text-zinc-500">Nothing yet.</p>}
      </Card>
      </div>
    </div>
  );
}
