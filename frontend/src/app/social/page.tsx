"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { getApiBase } from "@/lib/api";
import { getToken, request } from "@/lib/session";
import CloudBrowser from "@/components/hub/CloudBrowser";
import { Button, Card, Notice, Tabs, inputClass, useAction } from "@/components/hub/ui";

interface Connection { id: string; platform: string; kind: "social" | "cloud"; name: string; status: string }
interface Media { id: string; name: string; mime: string }
interface Post { id: string; title: string; text: string; status: string; scheduled_at: string; error: string | null; platforms: string[] }
interface Rule { id: string; name: string; every_hours: number; enabled: number; last_result: string | null; targets: string[] }

const SOCIAL: [string, string, string][] = [
  ["youtube", "YouTube", "Your channel"],
  ["instagram", "Instagram", "Business or Creator account linked to a Facebook Page"],
  ["facebook", "Facebook", "Pages you manage"],
  ["linkedin", "LinkedIn", "Your profile"],
];
const CLOUD: [string, string][] = [["gdrive", "Google Drive"], ["onedrive", "OneDrive"]];
const EMPTY_S3 = { name: "", access_key: "", secret_key: "", bucket: "", region: "", endpoint: "" };

export default function SocialHubPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<"accounts" | "compose" | "posts" | "automation">("accounts");
  const [connections, setConnections] = useState<Connection[]>([]);
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const [media, setMedia] = useState<Media[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const { message, setMessage, busy, run } = useAction();

  const [s3, setS3] = useState(EMPTY_S3);
  const [draft, setDraft] = useState({ title: "", text: "", media_id: "", when: "", youtube_privacy: "public" });
  const [targets, setTargets] = useState<string[]>([]);
  const [source, setSource] = useState("");
  const [auto, setAuto] = useState({ name: "", folder: "", folderPath: "Home", caption: "{filename}", every_hours: 24 });

  const social = connections.filter((c) => c.kind === "social");
  const clouds = connections.filter((c) => c.kind === "cloud");
  const names = Object.fromEntries(connections.map((c) => [c.id, c.name]));

  const loadConnections = useCallback(async () => {
    const data = await request<{ connections: Connection[]; available: Record<string, boolean> }>("/api/social/connections");
    setConnections(data.connections);
    setAvailable(data.available);
  }, []);
  const loadMedia = useCallback(async () => setMedia((await request<{ media: Media[] }>("/api/social/media")).media), []);
  const loadPosts = useCallback(async () => setPosts((await request<{ posts: Post[] }>("/api/social/posts")).posts), []);
  const loadRules = useCallback(async () => setRules((await request<{ automations: Rule[] }>("/api/social/automations")).automations), []);

  useEffect(() => {
    run(async () => { await Promise.all([loadConnections(), loadMedia(), loadPosts(), loadRules()]); });
  }, [run, loadConnections, loadMedia, loadPosts, loadRules]);

  // The popup reports back when the provider has redirected to our callback.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.source !== "omnistudio-oauth") return;
      setMessage({ text: event.data.message, error: !event.data.ok });
      loadConnections();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [loadConnections, setMessage]);

  useEffect(() => {
    if (tab !== "posts" && tab !== "automation") return;
    const timer = setInterval(() => { loadPosts(); loadRules(); }, 5000);
    return () => clearInterval(timer);
  }, [tab, loadPosts, loadRules]);

  const connect = (target: string) => {
    // Open inside the click so popup blockers allow it.
    const popup = window.open("about:blank", "omnistudio-connect", "width=600,height=720");
    run(async () => {
      try {
        const data = await request<{ url: string }>(`/api/social/connect/${target}`, "POST");
        if (!popup) throw new Error("Please allow popups for this site and try again.");
        popup.location.href = data.url;
        const timer = setInterval(() => {
          if (popup.closed) { clearInterval(timer); loadConnections(); }
        }, 1000);
      } catch (err) {
        popup?.close();
        throw err;
      }
    });
  };

  const disconnect = (c: Connection) => {
    if (!window.confirm(`Disconnect ${c.name}?`)) return;
    run(async () => { await request(`/api/social/connections/${c.id}`, "DELETE"); await loadConnections(); });
  };

  const upload = (file?: File) => {
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    run(async () => {
      const saved = await request<Media>("/api/social/media", "POST", body);
      await loadMedia();
      setDraft((d) => ({ ...d, media_id: saved.id }));
    }, "File uploaded.");
  };

  const importFile = (fileId: string) =>
    run(async () => {
      const saved = await request<Media>(`/api/social/cloud/${source}/import`, "POST", { file_id: fileId });
      await loadMedia();
      setDraft((d) => ({ ...d, media_id: saved.id }));
    }, "Imported from cloud.");

  const publish = () =>
    run(async () => {
      await request("/api/social/posts", "POST", {
        title: draft.title, text: draft.text, media_id: draft.media_id || null, targets,
        youtube_privacy: draft.youtube_privacy,
        scheduled_at: draft.when ? new Date(draft.when).toISOString() : null,
      });
      setDraft({ title: "", text: "", media_id: "", when: "", youtube_privacy: "public" });
      setTargets([]);
      await loadPosts();
      setTab("posts");
    }, draft.when ? "Post scheduled." : "Publishing started.");

  const createRule = () =>
    run(async () => {
      await request("/api/social/automations", "POST", {
        name: auto.name, source_id: source, folder: auto.folder, caption: auto.caption,
        every_hours: auto.every_hours, targets,
      });
      setTargets([]);
      await loadRules();
    }, "Automation created. The first file is posted within a minute.");

  const selected = media.find((m) => m.id === draft.media_id);
  const fileUrl = (id: string) =>
    `${getApiBase()}/api/social/media/${id}/file?access_token=${encodeURIComponent(getToken() ?? "")}`;

  const targetPicker = (
    <div className="flex flex-wrap gap-2">
      {social.map((c) => (
        <label key={c.id} className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-white/10 px-3 py-2 text-xs cursor-pointer">
          <input type="checkbox" checked={targets.includes(c.id)}
            onChange={(e) => setTargets(e.target.checked ? [...targets, c.id] : targets.filter((t) => t !== c.id))} />
          <b className="capitalize">{c.platform}</b> {c.name}
        </label>
      ))}
      {!social.length && <p className="text-xs text-zinc-500">Connect a social account first (Accounts tab).</p>}
    </div>
  );

  const cloudPicker = (
    <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
      <option value="">Choose a connected drive...</option>
      {clouds.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );

  const connectionList = (list: Connection[]) =>
    list.map((c) => (
      <div key={c.id} className="flex items-center justify-between gap-2 rounded-xl bg-zinc-100 dark:bg-white/[0.04] px-3 py-2 text-xs">
        <span className="truncate"><b className="capitalize">{c.platform}</b> · {c.name}
          {c.status !== "connected" && <span className="text-rose-500"> ({c.status}, connect again)</span>}</span>
        <Button variant="danger" onClick={() => disconnect(c)}>Disconnect</Button>
      </div>
    ));

  return (
    <div className="space-y-4 max-w-4xl w-full mx-auto">
      <div>
        <h1 className="text-lg font-extrabold text-zinc-900 dark:text-white">Social Hub</h1>
        <p className="text-xs text-zinc-500">Connect accounts once, then post or automate from here.</p>
      </div>
      <Tabs tabs={[["accounts", "Accounts"], ["compose", "Create post"], ["posts", "Posts"], ["automation", "Automation"]]}
        active={tab} onChange={(t) => { setTab(t); setTargets([]); setMessage(null); }} />
      <Notice message={message} />

      {tab === "accounts" && (
        <>
          {can("social.connect") && (
            <Card title="Social media" hint="A window opens at the platform. You only click Allow; no passwords or API keys here.">
              <div className="grid sm:grid-cols-2 gap-2">
                {SOCIAL.map(([key, label, hint]) => (
                  <Button key={key} className="text-left py-3" disabled={busy || !available[key]} onClick={() => connect(key)}>
                    Connect {label}
                    <span className="block font-normal text-zinc-500">{available[key] ? hint : "Not set up by the admin yet"}</span>
                  </Button>
                ))}
              </div>
              {connectionList(social)}
            </Card>
          )}
          {can("cloud.connect") && (
            <Card title="Cloud storage" hint="Read-only access, used to pick the files you want to post.">
              <div className="flex flex-wrap gap-2">
                {CLOUD.map(([key, label]) => (
                  <Button key={key} disabled={busy || !available[key]} onClick={() => connect(key)}>
                    Connect {label}{!available[key] && " (not set up)"}
                  </Button>
                ))}
              </div>
              <details className="text-xs">
                <summary className="cursor-pointer font-bold">Connect S3 compatible storage (AWS, R2, Wasabi)</summary>
                <p className="text-zinc-500 mt-1">S3 has no sign-in popup, so it needs an access key. Use a read-only key.</p>
                <form className="grid sm:grid-cols-2 gap-2 mt-2"
                  onSubmit={(e) => { e.preventDefault(); run(async () => {
                    await request("/api/social/connect-s3", "POST", s3); setS3(EMPTY_S3); await loadConnections();
                  }, "Storage connected."); }}>
                  {([["name", "Label"], ["bucket", "Bucket"], ["access_key", "Access key"], ["secret_key", "Secret key"],
                    ["region", "Region (optional)"], ["endpoint", "Endpoint https://... (R2, Wasabi)"]] as const).map(([key, label]) => (
                    <input key={key} className={inputClass} placeholder={label} type={key === "secret_key" ? "password" : "text"}
                      required={["bucket", "access_key", "secret_key"].includes(key)} autoComplete="off"
                      value={s3[key]} onChange={(e) => setS3({ ...s3, [key]: e.target.value })} />
                  ))}
                  <Button type="submit" variant="primary" disabled={busy}>Connect storage</Button>
                </form>
              </details>
              {connectionList(clouds)}
            </Card>
          )}
        </>
      )}

      {tab === "compose" && (
        <>
          <Card title="1. Choose media" hint="Upload from this device or import from a connected drive. Photos and videos up to 500 MB.">
            <input type="file" accept=".jpg,.jpeg,.png,.webp,.mp4,.mov" className="text-xs" disabled={busy}
              onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
            {clouds.length > 0 && cloudPicker}
            {source && <CloudBrowser connectionId={source} onFile={importFile} />}
            <div className="flex gap-2 items-center">
              <select className={inputClass} value={draft.media_id} onChange={(e) => setDraft({ ...draft, media_id: e.target.value })}>
                <option value="">Text only (no file)</option>
                {media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {draft.media_id && (
                <Button variant="danger" onClick={() => run(async () => {
                  await request(`/api/social/media/${draft.media_id}`, "DELETE");
                  setDraft({ ...draft, media_id: "" }); await loadMedia();
                })}>Delete file</Button>
              )}
            </div>
            {selected && (selected.mime.startsWith("video")
              ? <video src={fileUrl(selected.id)} controls className="max-h-64 rounded-xl" />
              : <img src={fileUrl(selected.id)} alt={selected.name} className="max-h-64 rounded-xl" />)}
          </Card>
          <Card title="2. Write and choose accounts">
            <input className={inputClass} placeholder="Title (used by YouTube)" maxLength={100} value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            <textarea className={inputClass} rows={5} placeholder="Caption / description" maxLength={5000} value={draft.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            {targetPicker}
            <div className="grid sm:grid-cols-2 gap-2">
              <label className="text-xs text-zinc-500">Schedule (empty = post now)
                <input type="datetime-local" className={inputClass} value={draft.when}
                  onChange={(e) => setDraft({ ...draft, when: e.target.value })} />
              </label>
              <label className="text-xs text-zinc-500">YouTube visibility
                <select className={inputClass} value={draft.youtube_privacy}
                  onChange={(e) => setDraft({ ...draft, youtube_privacy: e.target.value })}>
                  <option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option>
                </select>
              </label>
            </div>
            <Button variant="primary" disabled={busy || !targets.length} onClick={publish}>
              {draft.when ? "Schedule post" : "Post now"}
            </Button>
          </Card>
        </>
      )}

      {tab === "posts" && (
        <Card title="Your posts">
          {posts.map((p) => (
            <div key={p.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <b className="truncate">{p.title}</b>
                <span className={p.status === "published" ? "text-emerald-500" : p.status === "failed" ? "text-rose-500" : "text-amber-500"}>
                  {p.status}
                </span>
              </div>
              <p className="text-zinc-500 capitalize">{p.platforms.join(", ")} · {new Date(p.scheduled_at).toLocaleString()}</p>
              {p.error && <p className="text-rose-500 whitespace-pre-line">{p.error}</p>}
              <div className="flex gap-1">
                {["failed", "partial"].includes(p.status) && (
                  <Button onClick={() => run(async () => { await request(`/api/social/posts/${p.id}/retry`, "POST"); await loadPosts(); })}>
                    Retry failed
                  </Button>
                )}
                <Button variant="danger" onClick={() => window.confirm("Remove this post from the list? Live posts stay on the platform.")
                  && run(async () => { await request(`/api/social/posts/${p.id}`, "DELETE"); await loadPosts(); })}>
                  Remove
                </Button>
              </div>
            </div>
          ))}
          {!posts.length && <p className="text-xs text-zinc-500">No posts yet.</p>}
        </Card>
      )}

      {tab === "automation" && (
        <>
          <Card title="Auto-post a cloud folder" hint="Every interval, the oldest file not yet posted goes to the selected accounts.">
            <input className={inputClass} placeholder="Automation name" value={auto.name} onChange={(e) => setAuto({ ...auto, name: e.target.value })} />
            {cloudPicker}
            {source && <CloudBrowser connectionId={source}
              onFolder={(folder, folderPath) => setAuto((a) => ({ ...a, folder, folderPath }))} />}
            <p className="text-xs">Watching: <b>{auto.folderPath}</b></p>
            <textarea className={inputClass} rows={3} value={auto.caption} onChange={(e) => setAuto({ ...auto, caption: e.target.value })} />
            <p className="text-[11px] text-zinc-500">{"{filename}"} is replaced by the file name.</p>
            <label className="text-xs text-zinc-500">Post one file every (hours)
              <input type="number" min={1} max={720} className={inputClass} value={auto.every_hours}
                onChange={(e) => setAuto({ ...auto, every_hours: Number(e.target.value) })} />
            </label>
            {targetPicker}
            <Button variant="primary" disabled={busy || !source || !targets.length || !auto.name} onClick={createRule}>Create automation</Button>
          </Card>
          <Card title="Your automations">
            {rules.map((r) => (
              <div key={r.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-1">
                <div className="flex justify-between gap-2"><b>{r.name}</b><span>{r.enabled ? "On" : "Paused"}</span></div>
                <p className="text-zinc-500">Every {r.every_hours} h to {r.targets.map((t) => names[t] ?? "removed account").join(", ")}</p>
                {r.last_result && <p className="text-zinc-500">Last run: {r.last_result}</p>}
                <div className="flex gap-1">
                  <Button onClick={() => run(async () => { await request(`/api/social/automations/${r.id}`, "PATCH", { enabled: !r.enabled }); await loadRules(); })}>
                    {r.enabled ? "Pause" : "Resume"}
                  </Button>
                  <Button variant="danger" onClick={() => window.confirm(`Delete "${r.name}"?`)
                    && run(async () => { await request(`/api/social/automations/${r.id}`, "DELETE"); await loadRules(); })}>Delete</Button>
                </div>
              </div>
            ))}
            {!rules.length && <p className="text-xs text-zinc-500">No automations yet.</p>}
          </Card>
        </>
      )}
    </div>
  );
}
