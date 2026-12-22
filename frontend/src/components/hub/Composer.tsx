"use client";

import SocialIcon from "@/components/social/SocialIcons";

import React, { useState } from "react";
import { request } from "@/lib/session";
import MediaPicker from "@/components/hub/MediaPicker";
import { Button, Card, inputClass, Select } from "@/components/hub/ui";
import { Connection, Media, Post, Snippet, fileUrl, toLocalInput } from "@/components/hub/types";

const LIMITS: Record<string, number> = { instagram: 2200, youtube: 5000, facebook: 5000, linkedin: 3000 };
type Fields = Record<string, string | boolean>;
type Options = Record<string, Fields>;

export interface Draft {
  id: string; title: string; text: string; media_id: string; when: string; targets: string[]; options: Options;
}
export const emptyDraft: Draft = { id: "", title: "", text: "", media_id: "", when: "", targets: [], options: {} };

export const draftFromPost = (post: Post): Draft => ({
  id: post.id, title: post.title, text: post.text, media_id: post.media_id ?? "",
  when: post.status === "scheduled" ? toLocalInput(post.scheduled_at) : "",
  targets: post.targets,
  options: Object.fromEntries(Object.entries(post.options).filter(([, v]) => typeof v === "object")) as Options,
});

interface Review { score?: number; strengths?: string[]; problems?: string[]; suggestions?: string[]; better_caption?: string; hashtags?: string[] }

export default function Composer({ connections, media, snippets, draft, setDraft, run, busy, reloadMedia, reloadSnippets, onSaved }: {
  connections: Connection[]; media: Media[]; snippets: Snippet[]; draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>; busy: boolean;
  reloadMedia: () => Promise<void>; reloadSnippets: () => Promise<void>; onSaved: () => Promise<void>;
}) {
  const [ai, setAi] = useState({ brief: "", tone: "friendly", language: "English" });
  const [review, setReview] = useState<Review | null>(null);
  const social = connections.filter((c) => c.kind === "social");
  const platforms = [...new Set(social.filter((c) => draft.targets.includes(c.id)).map((c) => c.platform))];
  const selected = media.find((m) => m.id === draft.media_id);
  const [local,setLocal] = useState<File|null>(null);
  const [preview,setPreview] = useState("");
  const [showPreview,togglePreview] = useState(false);
  React.useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview]);
  const src = local ? preview : selected ? fileUrl(selected.id) : "";
  const isVideo=local ? /\.(mp4|mov)$/i.test(local.name) : selected?.mime.startsWith("video");
  const [view,setView] = useState("");
  const platform = platforms.includes(view)?view:platforms[0];
  const limit = Math.min(...platforms.map((p) => LIMITS[p] ?? 5000), 5000);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const option = (platform: string, key: string) => draft.options[platform]?.[key] ?? "";
  const setOption = (platform: string, key: string, value: string | boolean) =>
    setDraft((d) => ({ ...d, options: { ...d.options, [platform]: { ...d.options[platform], [key]: value } } }));

  const field = (platform: string, key: string, label: string, area = false) =>
    area ? (
      <textarea aria-label={label} className={inputClass} rows={3} placeholder={label} value={String(option(platform, key))}
        onChange={(e) => setOption(platform, key, e.target.value)} />
    ) : (
      <input aria-label={label} className={inputClass} placeholder={label} value={String(option(platform, key))}
        onChange={(e) => setOption(platform, key, e.target.value)} />
    );
  const choice = (platform: string, key: string, label: string, choices: [string, string][]) => (
    <label className="text-xs text-zinc-500">{label}
      <Select aria-label={label} className={inputClass} value={String(option(platform, key) || choices[0][0])}
        onChange={(e) => setOption(platform, key, e.target.value)}>
        {choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </Select>
    </label>
  );
  const check = (platform: string, key: string, label: string, fallback: boolean) => (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={Boolean(draft.options[platform]?.[key] ?? fallback)}
        onChange={(e) => setOption(platform, key, e.target.checked)} />{label}
    </label>
  );

  const write = () => run(async () => {
    const data = await request<{ result: Record<string, { title?: string; caption?: string; tags?: string }> }>("/api/ai/write", "POST", {
      platforms: platforms.length ? platforms : ["instagram"], brief: ai.brief || draft.text, tone: ai.tone,
      language: ai.language, media_id: selected && !selected.mime.startsWith("audio") ? selected.id : null,
    });
    const answers = Object.entries(data.result).map(([k, v]) => [k.toLowerCase(), v] as const);
    setDraft((d) => {
      const options = { ...d.options };
      for (const [platform, value] of answers) {
        options[platform] = { ...options[platform], caption: value.caption ?? "" };
        if (platform === "youtube") Object.assign(options[platform], { title: value.title ?? "", tags: String(value.tags ?? "") });
      }
      return { ...d, options, text: d.text || answers[0]?.[1].caption || "", title: d.title || answers[0]?.[1].title || "" };
    });
  }, "AI captions filled in. Edit them before posting.");

  const analyse = () => run(async () => {
    const data = await request<{ result: Review }>("/api/ai/analyse", "POST", {
      platforms, title: draft.title, text: draft.text,
      media_id: selected && !selected.mime.startsWith("audio") ? selected.id : null,
    });
    setReview(data.result);
  });

  const save = (mode: "publish" | "draft" | "queue") => run(async () => {
    if(mode==="publish" && draft.when && new Date(draft.when).getTime()<=Date.now()) throw new Error("Choose a future time or clear the schedule.");
    let mediaId=draft.media_id;
    if(local){
      const form=new FormData();
      form.append("file",local);
      const stored=await request<Media>("/api/social/media","POST",form);
      mediaId=stored.id;
      set({media_id:mediaId});
      setLocal(null);
      await reloadMedia();
    }
    const body = {
      mode, title: draft.title, text: draft.text, media_id: mediaId || null, targets: draft.targets,
      options: draft.options,
      youtube_privacy: String(option("youtube", "privacy") || "public"),
      scheduled_at: mode !== "queue" && draft.when ? new Date(draft.when).toISOString() : null,
    };
    await request(draft.id ? `/api/social/posts/${draft.id}` : "/api/social/posts", draft.id ? "PUT" : "POST", body);
    setDraft(emptyDraft);
    setReview(null);
    await onSaved();
  }, mode === "draft" ? "Draft saved." : mode === "queue" ? "Added to the queue." : draft.when ? "Post scheduled." : "Publishing started.");

  const saveSnippet = () => {
    const name = window.prompt("Name for this saved text");
    if (!name) return;
    const kind = draft.text.trim().startsWith("#") ? "hashtags" : "caption";
    run(async () => { await request("/api/social/snippets", "POST", { kind, name, body: draft.text }); await reloadSnippets(); }, "Saved.");
  };

  return (
    <>
      {draft.id && (
        <p className="text-xs rounded-xl bg-amber-500/10 px-3 py-2">
          Editing a saved post. <button type="button" className="underline cursor-pointer" onClick={() => {setLocal(null);setDraft(emptyDraft)}}>Start a new one instead</button>
        </p>
      )}
      <div className="sticky top-1 z-10 flex rounded-xl bg-[var(--bg-secondary)] p-1 shadow-sm xl:hidden">
        {["Compose","Preview"].map((name,i)=><button key={name} onClick={()=>togglePreview(!!i)} className={"flex-1 rounded-lg py-2 text-xs font-semibold "+(showPreview===!!i?"bg-emerald-700 text-white":"")}>{name}</button>)}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className={"min-w-0 space-y-3 "+(showPreview?"hidden xl:block":"")}>
      <Card title="Media" hint="Device preview stays local until save or publish. Cloud imports use storage immediately.">
        <MediaPicker onLocal={file=>{setLocal(file);setPreview(URL.createObjectURL(file));set({media_id:""})}} clouds={connections.filter((c) => c.kind === "cloud")} run={run} busy={busy}
          onAdded={async (m) => { await reloadMedia(); setLocal(null); set({ media_id: m.id }); }} />
        {local ? <div className="flex items-center gap-2 text-xs"><span className="flex-1 truncate">{local.name}</span><Button disabled={busy} onClick={()=>setLocal(null)}>Remove</Button></div> :
        <div className="flex gap-2 items-center">
          <Select aria-label="Media file" className={inputClass} value={draft.media_id} onChange={(e) => set({ media_id: e.target.value })}>
            <option value="">Text only (no file)</option>
            {media.filter((m) => !m.mime.startsWith("audio")).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          {draft.media_id && (
            <Button variant="danger" onClick={() => window.confirm("Delete this file?") && run(async () => {
              await request(`/api/social/media/${draft.media_id}`, "DELETE");
              set({ media_id: "" });
              await reloadMedia();
            })}>Delete file</Button>
          )}
        </div>}
        <p className="text-xs text-zinc-500">2 GB library limit · delete unused files to free space.</p>
      </Card>
      <Card title="Accounts">
        <div className="flex flex-wrap gap-2">
          {social.map((c) => (
            <label key={c.id} className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-white/10 px-3 py-2 text-xs cursor-pointer">
              <input type="checkbox" checked={draft.targets.includes(c.id)}
                onChange={(e) => set({ targets: e.target.checked ? [...draft.targets, c.id] : draft.targets.filter((t) => t !== c.id) })} />
              <SocialIcon platform={c.platform} size={24} /><b className="capitalize">{c.platform}</b> {c.name}
            </label>
          ))}
          {!social.length && <p className="text-xs text-zinc-500">Connect a social account first (Accounts tab).</p>}
        </div>
      </Card>

      <details className="rounded-xl border border-zinc-200 p-3 dark:border-white/10">
        <summary className="cursor-pointer text-sm font-bold">AI caption assistant</summary>
      <Card title="AI helper" hint="Manage AI keys in account settings.">
        <input aria-label="What is this post about?" className={inputClass} placeholder="What is this post about?" value={ai.brief} onChange={(e) => setAi({ ...ai, brief: e.target.value })} />
        <div className="flex flex-wrap gap-2 items-center">
          <Select aria-label="Tone" className={`${inputClass} !w-auto`} value={ai.tone} onChange={(e) => setAi({ ...ai, tone: e.target.value })}>
            {["friendly", "professional", "funny", "inspiring", "sales"].map((t) => <option key={t}>{t}</option>)}
          </Select>
          <Select aria-label="Language" className={`${inputClass} !w-auto`} value={ai.language} onChange={(e) => setAi({ ...ai, language: e.target.value })}>
            {["English", "Hindi", "Hinglish", "Marathi", "Gujarati", "Tamil", "Telugu", "Bengali"].map((t) => <option key={t}>{t}</option>)}
          </Select>
          <Button variant="primary" disabled={busy} onClick={write}>Write captions</Button>
          <Button disabled={busy || (!draft.text && !draft.media_id)} onClick={analyse}>Analyse my post</Button>
        </div>
        {review && (
          <div className="text-xs space-y-1 rounded-xl bg-zinc-100 dark:bg-white/[0.04] p-3">
            <p><b>Score: {review.score ?? "-"}/100</b></p>
            {review.strengths?.map((s, i) => <p key={`s${i}`}>✓ {s}</p>)}
            {review.problems?.map((s, i) => <p key={`p${i}`}>✗ {s}</p>)}
            {review.suggestions?.map((s, i) => <p key={`t${i}`}>→ {s}</p>)}
            {review.better_caption && (
              <p className="whitespace-pre-line">
                <b>Suggested caption:</b> {review.better_caption}{" "}
                <button type="button" className="underline text-emerald-600 cursor-pointer"
                  onClick={() => set({ text: `${review.better_caption}\n${(review.hashtags ?? []).map((h) => `#${h.replace(/^#/, "")}`).join(" ")}`.trim() })}>
                  Use it
                </button>
              </p>
            )}
          </div>
        )}
      </Card>

      </details>
      </div>
      <div className={"min-w-0 space-y-3 "+(showPreview?"hidden xl:block":"")}>
      <Card title="Write">
        <input aria-label="Title" className={inputClass} placeholder="Title" maxLength={100} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
        <textarea aria-label="Caption / description" className={inputClass} rows={4} placeholder="Caption / description" maxLength={5000} value={draft.text}
          onChange={(e) => set({ text: e.target.value })} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
          <span className={draft.text.length > limit ? "text-rose-500" : ""}>{draft.text.length} / {limit}</span>
          <div className="flex gap-2">
            {snippets.length > 0 && (
              <Select aria-label="Insert a saved snippet" className={`${inputClass} !w-auto !py-1`} value="" onChange={(e) => {
                const found = snippets.find((s) => s.id === e.target.value);
                if (found) set({ text: draft.text ? `${draft.text}\n${found.body}` : found.body });
              }}>
                <option value="">Insert saved text...</option>
                {snippets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
            <Button disabled={!draft.text} onClick={saveSnippet}>Save text</Button>
          </div>
        </div>

        {platforms.includes("instagram") && (
          <details className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
            <summary className="text-xs font-bold cursor-pointer">Instagram options</summary>
            {field("instagram", "caption", "Instagram caption (optional, overrides main)", true)}
            {field("instagram", "first_comment", "First comment (hashtags go well here)")}
            {choice("instagram", "post_type", "Post type", [["feed", "Post / Reel"], ["story", "Story"]])}
            {check("instagram", "share_to_feed", "Show Reel on the profile grid", true)}
          </details>
        )}
        {platforms.includes("youtube") && (
          <details className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
            <summary className="text-xs font-bold cursor-pointer">YouTube options</summary>
            {field("youtube", "title", "YouTube title (max 100)")}
            {field("youtube", "caption", "Description (optional, overrides main)", true)}
            {field("youtube", "tags", "Tags, comma separated")}
            <div className="grid sm:grid-cols-2 gap-2">
              {choice("youtube", "privacy", "Visibility", [["public", "Public"], ["unlisted", "Unlisted"], ["private", "Private"]])}
              {choice("youtube", "category", "Category", [["22", "People & Blogs"], ["27", "Education"], ["24", "Entertainment"],
                ["26", "How-to & Style"], ["28", "Science & Tech"], ["10", "Music"], ["20", "Gaming"], ["25", "News"]])}
            </div>
            {check("youtube", "made_for_kids", "Made for kids", false)}
          </details>
        )}
        {platforms.includes("facebook") && (
          <details className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
            <summary className="text-xs font-bold cursor-pointer">Facebook options</summary>
            {field("facebook", "caption", "Facebook message (optional, overrides main)", true)}
            {field("facebook", "link", "Link (text-only posts)")}
            {field("facebook", "first_comment", "First comment")}
          </details>
        )}
        {platforms.includes("linkedin") && (
          <details className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 space-y-2">
            <summary className="text-xs font-bold cursor-pointer">LinkedIn options</summary>
            {field("linkedin", "caption", "LinkedIn text (optional, overrides main)", true)}
            {choice("linkedin", "visibility", "Who can see it", [["PUBLIC", "Anyone"], ["CONNECTIONS", "Connections only"]])}
          </details>
        )}
      </Card>

      <Card title="Publish">
        <label className="text-xs text-zinc-500">Schedule · local time
          <input aria-label="Date and time to publish" type="datetime-local" className={inputClass+" mt-2 cursor-pointer rounded-xl border-emerald-600/30 bg-emerald-500/5"}  value={draft.when} onChange={(e) => set({ when: e.target.value })} />
        </label>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {[1,24].map(hours=><button type="button" key={hours} className="cursor-pointer rounded-lg bg-emerald-500/10 px-2 py-1" onClick={()=>set({when:toLocalInput(new Date(Date.now()+hours*3600000).toISOString())})}>{hours===1?"In 1 hour":"Tomorrow"}</button>)}
          {draft.when&&<button type="button" onClick={()=>set({when:""})}>Clear</button>}
        </div>
        <div className="flex flex-wrap gap-2 pt-3">
          <Button variant="primary" disabled={busy || !draft.targets.length} onClick={() => save("publish")}>
            {draft.when ? "Schedule" : "Post now"}
          </Button>
          <Button disabled={busy || !draft.targets.length} onClick={() => save("queue")}>Add to queue</Button>
          <Button disabled={busy} onClick={() => save("draft")}>Save draft</Button>
        </div>
      </Card>
      </div>
      <div className={"min-w-0 space-y-3 xl:sticky xl:top-20 "+(!showPreview?"hidden xl:block":"")}>
        <Card title="Live preview">
          <div className="flex flex-wrap gap-2">
            {platforms.map(p=><button key={p} onClick={()=>setView(p)} aria-pressed={p===platform} className={"flex items-center gap-2 rounded-lg px-2 py-1 text-xs capitalize "+(p===platform?"ring-1 ring-emerald-600":"")}>
              <SocialIcon platform={p} size={20}/>{p}</button>)}
          </div>
          <p className="truncate text-xs font-bold">{social.filter(c=>c.platform===platform&&draft.targets.includes(c.id)).map(c=>c.name).join(", ")||"Your post"}</p>
          {src ? (isVideo ? <video key={src} controls src={src} className="h-52 w-full rounded-xl bg-black object-contain"/> :
            <img src={src} className="h-52 w-full rounded-xl object-contain" alt="Post preview"/>) :
            <div className="grid h-32 place-items-center rounded-xl bg-zinc-500/5 text-xs text-zinc-500">Photo or video preview</div>}
          <div className="max-h-36 overflow-auto text-sm whitespace-pre-wrap break-words"><b>{String(option(platform,"title")||draft.title)}</b>
            <p>{String(option(platform,"caption")||draft.text||"Your caption appears here")}</p></div>
          {draft.when && <p className="text-xs text-emerald-600">{new Date(draft.when).toLocaleString()}</p>}
        </Card>
      </div>
      </div>
    </>
  );
}
