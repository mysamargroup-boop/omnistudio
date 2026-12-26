"use client";

import { Clapperboard, MessageCircle, PanelsTopLeft, ChartColumn, Users, ListOrdered, Workflow, CalendarDays, CircleCheck, FilePenLine, Plus, RefreshCw, Search, TriangleAlert } from "lucide-react";

import SocialIcon from "@/components/social/SocialIcons";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { request } from "@/lib/session";
import CloudBrowser from "@/components/hub/CloudBrowser";
import Comments from "@/components/hub/Comments";
import DriveVideos from "@/components/hub/DriveVideos";
import Composer, { Draft, draftFromPost, emptyDraft } from "@/components/hub/Composer";
import { Calendar, Queue } from "@/components/hub/Planner";
import { Activity, useConnect } from "@/components/hub/Workspace";
import Spinner from "@/components/ui/Spinner";
import { Button, Card, Notice, inputClass, useAction, Select, PasswordInput } from "@/components/hub/ui";
import { Connection, Media, Post, Snippet } from "@/components/hub/types";

interface Rule { id: string; name: string; every_hours: number; enabled: number; last_result: string | null; targets: string[] }

const SOCIAL: [string, string, string][] = [
  ["youtube", "YouTube", "Your channel"],
  ["instagram", "Instagram", "Sign in with Instagram · Business or Creator"],
  ["facebook", "Facebook", "Pages you manage"],
  ["linkedin", "LinkedIn", "Your profile"],
];
const CLOUD: [string, string][] = [["gdrive", "Google Drive"], ["onedrive", "OneDrive"]];
const EMPTY_S3 = { name: "", access_key: "", secret_key: "", bucket: "", region: "", endpoint: "" };

export default function SocialHubPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<"accounts" | "compose" | "calendar" | "posts" | "queue" | "automation" | "comments" | "videos" | "activity">("accounts");
  const [report, setReport] = useState<Record<string, number> | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const [media, setMedia] = useState<Media[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const { message, setMessage, busy, run } = useAction();

  const [s3, setS3] = useState(EMPTY_S3);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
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
    setLoaded(true);
  }, []);
  const loadMedia = useCallback(async () => setMedia((await request<{ media: Media[] }>("/api/social/media")).media), []);
  const loadPosts = useCallback(async () => {
    const data = await request<{ posts: Post[] }>("/api/social/posts");
    setPosts(data.posts);

  }, []);
  const loadRules = useCallback(async () => setRules((await request<{ automations: Rule[] }>("/api/social/automations")).automations), []);

  const loadSnippets = useCallback(async () => setSnippets((await request<{ snippets: Snippet[] }>("/api/social/snippets")).snippets), []);

  useEffect(() => {
    run(async () => { await Promise.all([loadConnections(), loadMedia(), loadPosts(), loadRules(), loadSnippets()]); });
  }, [run, loadConnections, loadMedia, loadPosts, loadRules, loadSnippets]);

  const {connect,feedback}=useConnect(loadConnections);
  const [accountId,setAccountId]=useState("");
  const account = social.find(c=>c.id===accountId) ?? social[0];
  useEffect(() => {
    if (tab !== "posts" && tab !== "automation" && tab !== "calendar" && tab !== "activity") return;
    const timer = setInterval(() => { loadPosts(); loadRules(); }, 5000);
    return () => clearInterval(timer);
  }, [tab, loadPosts, loadRules]);

  const disconnect = (c: Connection) => {
    if (!window.confirm(`Disconnect ${c.name}?`)) return;
    run(async () => { await request(`/api/social/connections/${c.id}`, "DELETE"); await loadConnections(); });
  };

  const openPost = (post: Post) => {
    if (!["draft", "scheduled", "failed"].includes(post.status)) { setTab("posts"); return; }
    setDraft(draftFromPost(post));
    setTab("compose");
  };

  const createRule = () =>
    run(async () => {
      await request("/api/social/automations", "POST", {
        name: auto.name, source_id: source, folder: auto.folder, caption: auto.caption,
        every_hours: auto.every_hours, targets,
      });
      setTargets([]);
      await loadRules();
    }, "Automation created. The first file is posted within a minute.");

  const targetPicker = (
    <div className="flex flex-wrap gap-2">
      {social.map((c) => (
        <label key={c.id} className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-white/10 px-3 py-2 text-xs cursor-pointer">
          <input type="checkbox" checked={targets.includes(c.id)}
            onChange={(e) => setTargets(e.target.checked ? [...targets, c.id] : targets.filter((t) => t !== c.id))} />
          <SocialIcon platform={c.platform} size={24} /><b className="capitalize">{c.platform}</b> {c.name}
        </label>
      ))}
      {!social.length && <p className="text-xs text-zinc-500">Connect a social account first (Accounts tab).</p>}
    </div>
  );

  const cloudPicker = (
    <Select aria-label="Storage to import from" className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
      <option value="">Choose a connected drive...</option>
      {clouds.map((c) => <option key={c.id} data-platform={c.platform} value={c.id}>{c.name}</option>)}
    </Select>
  );

  const loadReport = () => run(async () => {
    const data = await request<{ counts: Record<string, number> }>("/api/social/report");
    setReport(data.counts);
  });

  const filtered = posts.filter((post) => (!status || post.status === status) &&
    [post.title, post.text, ...post.platforms].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  const provider = (key: string, label: string, hint: string) => {
    const linked = connections.filter((c) => c.platform === key);
    const enabled = available[key];
    const reconnect = linked.some((c) => c.status !== "connected");
    return (
      <div key={key} className="rounded-2xl border border-zinc-200 p-4 transition-colors hover:border-emerald-500/50 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-3">
          <SocialIcon platform={key} size={42} />
          <div className="min-w-24 flex-1">
            <h3 className="text-sm font-bold leading-tight">{label}</h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{hint}</p>
          </div>
          {enabled || (loaded && key==="instagram") ? <Button disabled={busy} aria-label={"Connect " + label} onClick={() => connect(key)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border-emerald-600/30 bg-emerald-500/5 px-2.5 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400">
            <Plus size={14}/>{!enabled ? "Setup info" : reconnect ? "Reconnect" : linked.length ? "Add" : "Connect"}
          </Button> : <span className="max-w-20 text-right text-xs text-zinc-500">{loaded ? "Setup needed" : "Checking…"}</span>}
        </div>
        {key==="instagram" && loaded && <div className="mt-2 space-y-1 text-xs">
          {!enabled && <p className="text-amber-700 dark:text-amber-300">Direct login requires setup in Admin → Integrations → Instagram Login.</p>}
          {available.instagram_page && <button type="button" className="cursor-pointer text-emerald-700 underline dark:text-emerald-400" onClick={()=>connect("instagram_page")}>Connect via a linked Facebook Page</button>}
        </div>}
        {connectionList(linked)}
      </div>
    );
  };

  const connectionList = (list: Connection[]) => list.map((c) => (
    <div key={c.id} className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-2 text-xs dark:border-white/10">
      <SocialIcon platform={c.platform} size={23}/>
      {c.status === "connected" ? <CircleCheck className="text-emerald-600" size={16}/> : <TriangleAlert className="text-amber-600" size={16}/>}
      <span className="min-w-0 flex-1 truncate" title={c.name}>{c.name}</span>
      <span className="capitalize">{c.status}</span>
      {c.kind==="social" && <Button onClick={()=>{setAccountId(c.id);setTab("activity")}}>Dashboard</Button>}
      <Button variant="danger" className="px-1" disabled={busy} aria-label={"Disconnect " + c.name} onClick={() => disconnect(c)}>Disconnect</Button>
    </div>
  ));

  const showPosts = (next: string) => {
    setReport(null);
    setQuery("");
    setStatus(next);
    setTab("posts");
  };

  return (
    <div className="mx-auto w-full max-w-[1580px] space-y-5 text-zinc-900 dark:text-zinc-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Social Hub</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {loaded && !social.length && can("social.connect") ? "Connect your first channel to start publishing." : "Manage your channels and plan your posts."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button aria-label="Refresh accounts and posts" title="Refresh accounts and posts" disabled={busy}
            onClick={() => run(async () => { await Promise.all([loadConnections(), loadPosts()]); }, "Accounts and posts updated.")}>
            <RefreshCw size={16} className={busy ? "animate-spin" : ""}/>
          </Button>
          <Button variant="primary" className="inline-flex items-center gap-2 bg-emerald-700 py-2.5" onClick={() => setTab("compose")}>
            <Plus size={16}/>Create post
          </Button>
        </div>
      </div>
      {tab === "accounts" && (
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          {([["draft", "Drafts", FilePenLine], ["scheduled", "Scheduled", CalendarDays], ["failed", "Failed", TriangleAlert]] as const)
            .map(([key, label, Icon]) => (
              <button key={key} type="button" onClick={() => showPosts(key)}
                className="group flex cursor-pointer flex-col items-start gap-2 rounded-2xl border border-zinc-200 bg-[var(--bg-secondary)] p-3 text-left hover:border-emerald-500 sm:flex-row sm:items-center sm:gap-3 sm:p-4 dark:border-white/10">
                <span className={"rounded-xl p-2 " + (key === "failed" ? "bg-amber-500/10 text-amber-600" : key === "scheduled" ? "bg-blue-500/10 text-blue-600" : "bg-violet-500/10 text-violet-600")}><Icon size={19}/></span>
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">{label}</span>
                <strong className="text-xl sm:ml-auto">{posts.filter((p) => p.status === key).length}</strong>
              </button>
            ))}
        </div>
      )}
      {feedback}
      <div className="grid items-start gap-4 lg:grid-cols-[188px_minmax(0,1fr)]">
        <nav aria-label="Social Hub" className="flex flex-wrap gap-1 rounded-2xl border border-zinc-200 bg-[var(--bg-secondary)] p-2 lg:sticky lg:top-24 lg:flex-col dark:border-white/10">
          {([["accounts","Accounts",Users],["compose","Create post",FilePenLine],["activity","Dashboard",ChartColumn],
          ["calendar","Calendar",CalendarDays],["queue","Queue & bulk",ListOrdered],["posts","Posts",PanelsTopLeft],["videos","Drive videos",Clapperboard],["automation","Automation",Workflow],["comments","Comments & DM",MessageCircle]] as const).filter(([id])=>id!=="comments"||can("social.comments")).map(([id,label,Icon])=>
            <button key={id} aria-current={tab===id?"page":undefined} onClick={()=>{setTab(id);setTargets([]);setMessage(null);if(id==="posts")showPosts("")}}
              className={"flex cursor-pointer items-center gap-2 rounded-xl px-3 py-3 text-xs font-semibold transition "+(tab===id?"bg-emerald-700 text-white shadow-sm":"hover:bg-emerald-500/10")}>
              <Icon size={17}/>{label}
            </button>)}
        </nav>
        <div className="min-w-0 space-y-4">
      {busy && <Spinner size="sm" label="Working…"/>}
      <Notice message={message} />

      {tab === "accounts" && (
        <>
          {!can("social.connect") && !can("cloud.connect") && (
            <Card title="Your workspace" hint="An admin manages connection access. You can still prepare drafts and review posts.">
              <Button onClick={() => showPosts("draft")}>Open drafts</Button>
            </Card>
          )}
          {can("social.connect") && (
            <Card title="Social channels" hint="Choose a platform, then approve access in the window that opens.">
              <div className="grid gap-3 md:grid-cols-2">
                {SOCIAL.map(([key, label, hint]) => provider(key, label, hint))}
              </div>
            </Card>
          )}
          {can("cloud.connect") && (
            <Card title="Cloud storage" hint="Browse and import media with read-only access.">
              <div className="grid gap-3 md:grid-cols-2">
                {CLOUD.map(([key, label]) => provider(key, label, key === "gdrive" ? "Files from your Google account" : "Files from your Microsoft account"))}
              </div>
              <details className="text-xs">
                <summary className="cursor-pointer font-semibold"><SocialIcon platform="s3" className="mx-2 align-middle" size={28}/>Connect S3 storage (AWS, R2, Wasabi)</summary>
                <p className="text-zinc-500 mt-1">S3 has no sign-in popup, so it needs an access key. Use a read-only key.</p>
                <form className="grid sm:grid-cols-2 gap-2 mt-2"
                  onSubmit={(e) => { e.preventDefault(); run(async () => {
                    await request("/api/social/connect-s3", "POST", s3); setS3(EMPTY_S3); await loadConnections();
                  }, "Storage connected."); }}>
                  {([["name", "Label"], ["bucket", "Bucket"], ["access_key", "Access key"], ["secret_key", "Secret key"],
                    ["region", "Region (optional)"], ["endpoint", "Endpoint https://... (R2, Wasabi)"]] as const).map(([key, label]) => (
                    key === "secret_key" ? <PasswordInput aria-label={label} key={key} placeholder={label}
                      required={["bucket", "access_key", "secret_key"].includes(key)} autoComplete="off"
                      value={s3[key]} onChange={(e) => setS3({ ...s3, [key]: e.target.value })} /> : <input aria-label={label} key={key} className={inputClass} placeholder={label} type="text"
                      required={["bucket", "access_key", "secret_key"].includes(key)} autoComplete="off"
                      value={s3[key]} onChange={(e) => setS3({ ...s3, [key]: e.target.value })} />
                  ))}
                  <Button type="submit" variant="primary" disabled={busy}>Connect storage</Button>
                </form>
              </details>
              {connectionList(clouds.filter((c) => c.platform === "s3"))}
            </Card>
          )}
        </>
      )}

      {tab === "compose" && (
        <Composer connections={connections} media={media} snippets={snippets} draft={draft} setDraft={setDraft}
          run={run} busy={busy} reloadMedia={loadMedia} reloadSnippets={loadSnippets}
          onSaved={async () => { await loadPosts(); setTab("calendar"); }} />
      )}

      {tab === "comments" && <Comments canConnect={can("social.connect")} />}
      {tab === "videos" && <DriveVideos connections={connections} />}

      {tab === "calendar" && <Calendar posts={posts} onOpen={openPost} />}

      {tab === "queue" && (
        <Queue connections={connections} media={media} run={run} busy={busy} reloadMedia={loadMedia}
          onScheduled={async () => { await loadPosts(); setTab("calendar"); }} />
      )}

      {tab === "activity" && (account ? <>
        <Select aria-label="Channel dashboard" className={inputClass} value={account.id} onChange={e=>setAccountId(e.target.value)}>
          {social.map(c=><option key={c.id} data-platform={c.platform} value={c.id}>{c.name}</option>)}
        </Select>
        <Activity key={account.id} account={account} posts={posts}/>
      </> : <Card title="Channel dashboard"><Button onClick={()=>setTab("accounts")}>Connect your first account</Button></Card>)}

      {tab === "posts" && (
        <Card title="Your posts">
          {can("social.report") && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-zinc-500/5 p-3 text-xs">
              <Button disabled={busy} onClick={loadReport}>{report ? "Refresh report" : "View publishing report"}</Button>
              {report && <>
                <strong>All posts · {Object.values(report).reduce((total, count) => total + count, 0)}</strong>
                {Object.entries(report).map(([state, count]) => <span className="capitalize" key={state}>{state} · {count}</span>)}
                <a className="font-bold text-emerald-700 underline dark:text-emerald-400" download="publishing-report.csv"
                  href={"data:text/csv;charset=utf-8," + encodeURIComponent(["Status,Posts",
                    ...Object.entries(report).filter(([key]) => /^[a-z_]+$/i.test(key)).map(([key, count]) => key + "," + count)].join("\r\n"))}>
                  Download CSV
                </a>
              </>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-zinc-300 px-3 dark:border-white/15">
              <Search size={16}/><input aria-label="Search posts" className="min-w-0 flex-1 bg-transparent py-2 text-sm" placeholder="Search posts or platforms" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <select aria-label="Filter by status" className="rounded-xl border border-zinc-300 bg-[var(--bg-secondary)] p-2 text-sm dark:border-white/15" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              {["draft","scheduled","publishing","published","partial","failed"].map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
            </select>
            {(query || status) && <Button onClick={() => showPosts("")}>Clear</Button>}
          </div>
          {(query || status) && <p role="status" className="text-sm text-zinc-500">
            Showing {filtered.length} of {posts.length} loaded posts
          </p>}
          {filtered.map((p) => (
            <div key={p.id} className="rounded-xl border border-zinc-200 dark:border-white/10 p-3 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <b className="truncate">{p.title}</b>
                <span className={p.status === "published" ? "text-emerald-500" : p.status === "failed" ? "text-rose-500" : "text-amber-500"}>
                  {p.status}
                </span>
              </div>
              <p className="text-zinc-500 capitalize">{p.platforms.map((platform) => <span key={platform} className="mr-2 inline-flex items-center gap-1"><SocialIcon platform={platform} size={20}/>{platform}</span>)}{p.scheduled_at && new Date(p.scheduled_at).toLocaleString()}</p>
              {p.error && <p className="text-rose-500 whitespace-pre-line">{p.error}</p>}
              <div className="flex flex-wrap gap-1">
                {["draft", "scheduled", "failed"].includes(p.status) && <Button onClick={() => openPost(p)}>Edit</Button>}
                <Button onClick={() => { setDraft({ ...draftFromPost(p), id: "", when: "" }); setTab("compose"); }}>Duplicate</Button>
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
          {!filtered.length && <p className="text-sm text-zinc-500">{query || status ? "No posts match these filters." : "No posts yet."}</p>}
        </Card>
      )}

      {tab === "automation" && (
        <>
          <Card title="Auto-post a cloud folder" hint="Every interval, the oldest file not yet posted goes to the selected accounts.">
            <input aria-label="Automation name" className={inputClass} placeholder="Automation name" value={auto.name} onChange={(e) => setAuto({ ...auto, name: e.target.value })} />
            {cloudPicker}
            {source && <CloudBrowser connectionId={source} platform={clouds.find((c) => c.id === source)?.platform}
              onFolder={(folder, folderPath) => setAuto((a) => ({ ...a, folder, folderPath }))} />}
            <p className="text-xs">Watching: <b>{auto.folderPath}</b></p>
            <textarea aria-label="Automation caption" className={inputClass} rows={3} value={auto.caption} onChange={(e) => setAuto({ ...auto, caption: e.target.value })} />
            <p className="text-[11px] text-zinc-500">{"{filename}"} is replaced by the file name.</p>
            <label className="text-xs text-zinc-500">Post one file every (hours)
              <input aria-label="Hours between posts" type="number" min={1} max={720} className={inputClass} value={auto.every_hours}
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
      </div>
    </div>
  );
}
