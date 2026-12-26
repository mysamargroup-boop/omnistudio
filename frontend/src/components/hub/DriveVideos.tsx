"use client";

import React, { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/session";
import SocialIcon from "@/components/social/SocialIcons";
import CloudBrowser from "@/components/hub/CloudBrowser";
import { Button, Card, Notice, Select, useAction } from "@/components/hub/ui";
import { Connection } from "@/components/hub/types";

interface Suggestion { title?: string; caption?: string; hashtags?: string[] }
interface Job { id: string; name: string; status: string; video_name: string; script_source: string; suggestion: Suggestion; note: string; created_at: number }
interface Watch { source_id: string; folder_id: string; folder_name: string; targets: string[]; enabled: boolean; last_result: string }
interface View { watch: Watch | null; jobs: Job[]; whatsapp: { contact: string; ideas_days: number } | null; number_ready: boolean }

const STATUS: Record<string, [string, string]> = {
  arriving: ["Uploading", "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300"],
  ready: ["Queued", "bg-sky-500/15 text-sky-700 dark:text-sky-300"],
  analysing: ["Reading", "bg-sky-500/15 text-sky-700 dark:text-sky-300"],
  suggested: ["Ready, not sent", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  waiting: ["Waiting for you", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  scheduled: ["Scheduled", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"],
  published: ["Live", "bg-emerald-600 text-white"],
  failed: ["Problem", "bg-rose-500/15 text-rose-700 dark:text-rose-300"],
  skipped: ["Skipped", "bg-zinc-500/15 text-zinc-500"],
};

/** Videos put in a Drive folder are prepared by OmniStudio and finished by the user on WhatsApp. */
export default function DriveVideos({ connections }: { connections: Connection[] }) {
  const [view, setView] = useState<View | null>(null);
  const [form, setForm] = useState<{ source: string; folder: string; folderName: string; targets: string[] }>({ source: "", folder: "", folderName: "", targets: [] });
  const [code, setCode] = useState<{ code: string; link: string; minutes: number; number: string } | null>(null);
  const { message, busy, run } = useAction();
  const clouds = connections.filter((c) => c.kind === "cloud");
  const social = connections.filter((c) => c.kind === "social");

  const show = useCallback((next: View) => {
    setView(next);
    if (next.watch) setForm({ source: next.watch.source_id, folder: next.watch.folder_id, folderName: next.watch.folder_name, targets: next.watch.targets });
  }, []);
  const load = useCallback(async () => show(await request<View>("/api/social/videos")), [show]);
  useEffect(() => { run(load); }, [run, load]);
  const act = (path: string, method: string, body?: unknown, done?: string) => run(async () => show(await request<View>(path, method, body)), done);

  if (!view) return <Notice message={message} />;
  const platform = clouds.find((c) => c.id === form.source)?.platform;

  return (
    <div className="space-y-4">
      <Notice message={message} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title={<><SocialIcon platform="whatsapp" size={24} />1. Your WhatsApp</>}
          hint="OmniStudio messages you here when a video is ready, and you answer: post now, schedule, or change the captions.">
          {view.whatsapp ? (
            <div className="space-y-3 text-xs">
              <p className="rounded-xl bg-emerald-500/10 p-3">Linked to <b>+{view.whatsapp.contact}</b>. Reply in any language; English is used when unclear.</p>
              <label className="block space-y-1 font-semibold">Send me ideas for new videos
                <Select aria-label="Ideas" value={String(view.whatsapp.ideas_days)}
                  onChange={(e) => act("/api/social/videos/whatsapp-link", "PUT", { ideas_days: Number(e.target.value) }, "Saved.")}>
                  <option value="0">Never</option>
                  <option value="3">Every 3 days</option>
                  <option value="7">Every week</option>
                  <option value="14">Every 2 weeks</option>
                </Select>
              </label>
              <Button variant="danger" disabled={busy} onClick={() => act("/api/social/videos/whatsapp-link", "DELETE", undefined, "Unlinked.")}>Unlink WhatsApp</Button>
            </div>
          ) : !view.number_ready ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">The admin has not set up the OmniStudio WhatsApp number yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {code && <div className="space-y-2 rounded-xl bg-emerald-500/10 p-3">
                <p>Within {code.minutes} minutes, send <code className="select-all font-bold">{code.code}</code> from your WhatsApp to {code.number || "the OmniStudio number"}.</p>
                <div className="flex flex-wrap gap-2">
                  {code.link && <a className="rounded-xl bg-emerald-700 px-3.5 py-2 font-bold text-white" href={code.link} target="_blank" rel="noreferrer">Open WhatsApp</a>}
                  <Button onClick={() => run(load)}>I sent it</Button>
                </div>
              </div>}
              <Button variant="primary" disabled={busy} onClick={() => run(async () => setCode(await request("/api/social/videos/whatsapp-link", "POST")))}>Link WhatsApp</Button>
            </div>
          )}
        </Card>

        <Card title="2. Your Drive folder" hint="Make one folder per video inside it. Put the video in it, and if you have them a script.txt and a thumbnail image.">
          <pre className="rounded-xl bg-zinc-500/10 p-3 text-[11px] leading-relaxed">{"Videos/\n  Diwali offer/\n    video.mp4\n    script.txt      (optional)\n    thumbnail.jpg   (optional)"}</pre>
          {!clouds.length ? <p className="text-xs text-zinc-500">Connect Google Drive, OneDrive or S3 in <b>Accounts</b> first.</p> : <>
            <Select aria-label="Storage" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value, folder: "", folderName: "" })}>
              <option value="">Choose a storage...</option>
              {clouds.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            {form.source && <CloudBrowser connectionId={form.source} platform={platform}
              onFolder={(folder, path) => setForm((f) => ({ ...f, folder, folderName: path }))} />}
            <p className="text-xs">Watching: <b>{form.folderName || "no folder chosen yet"}</b></p>
            <div className="space-y-1">
              <p className="text-xs font-semibold">Post to these accounts unless you say otherwise on WhatsApp</p>
              <div className="flex flex-wrap gap-2">
                {social.map((c) => (
                  <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs ${form.targets.includes(c.id) ? "border-emerald-600/50 bg-emerald-500/5" : "border-zinc-200 dark:border-white/10"}`}>
                    <input type="checkbox" className="accent-emerald-600" checked={form.targets.includes(c.id)}
                      onChange={(e) => setForm({ ...form, targets: e.target.checked ? [...form.targets, c.id] : form.targets.filter((t) => t !== c.id) })} />
                    <SocialIcon platform={c.platform} size={18} />{c.name}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy || !form.source || !form.folderName}
                onClick={() => act("/api/social/videos/watch", "PUT", { source_id: form.source, folder_id: form.folder, folder_name: form.folderName, targets: form.targets },
                  "Saved. New video folders are checked every 5 minutes.")}>Save and watch this folder</Button>
              {view.watch?.enabled && <Button variant="danger" disabled={busy} onClick={() => act("/api/social/videos/watch", "DELETE", undefined, "Stopped watching.")}>Stop watching</Button>}
            </div>
            {view.watch && <p className="text-[11px] text-zinc-500">{view.watch.enabled ? "Watching" : "Paused"}. Last check: {view.watch.last_result || "not yet"}</p>}
          </>}
        </Card>
      </div>

      <Card title="3. Videos" hint="The video itself is never sent to an AI. The script comes from script.txt, or from the video's sound turned into text (needs a Gemini, Groq or OpenAI key).">
        {!view.jobs.length && <p className="text-xs text-zinc-500">No videos yet. Add a folder with a video to your watched folder.</p>}
        <ul className="divide-y divide-zinc-200 dark:divide-white/10">
          {view.jobs.map((job) => {
            const [label, tone] = STATUS[job.status] ?? [job.status, ""];
            return (
              <li key={job.id} className="flex flex-wrap items-start gap-3 py-3 text-xs">
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${tone}`}>{label}</span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-sm">{job.suggestion.title || job.name}</b>
                  <span className="text-zinc-500">{job.name} · {job.video_name}{job.script_source && ` · read from ${job.script_source}`}</span>
                  {job.suggestion.caption && <p className="mt-1 line-clamp-2 text-zinc-600 dark:text-zinc-300">{job.suggestion.caption}</p>}
                  {job.note && <p className="mt-1 text-amber-700 dark:text-amber-300">{job.note}</p>}
                </div>
                {job.status === "failed" && <Button disabled={busy} onClick={() => act(`/api/social/videos/jobs/${job.id}/retry`, "POST", undefined, "Trying again.")}>Try again</Button>}
                {!["published", "skipped"].includes(job.status) && <Button variant="danger" disabled={busy} onClick={() => act(`/api/social/videos/jobs/${job.id}/skip`, "POST", undefined, "Skipped.")}>Skip</Button>}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
