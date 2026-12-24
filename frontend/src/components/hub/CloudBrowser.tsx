"use client";

import React, { useEffect, useState } from "react";
import { Folder, FileVideo, ImageIcon } from "lucide-react";
import { request } from "@/lib/session";
import { Button, Notice, useAction } from "@/components/hub/ui";

interface Item { id: string; name: string; folder: boolean }

/* Minimal typing of the parts of Google Picker used here (https://developers.google.com/workspace/drive/picker). */
interface PickerBuilder {
  addView(v: unknown): PickerBuilder; setOAuthToken(t: string): PickerBuilder; setDeveloperKey(k: string): PickerBuilder;
  setAppId(id: string): PickerBuilder; enableFeature(f: string): PickerBuilder; setTitle(t: string): PickerBuilder;
  setCallback(cb: (data: Record<string, unknown>) => void): PickerBuilder; build(): { setVisible(v: boolean): void };
}
interface DocsView { setIncludeFolders(v: boolean): DocsView; setSelectFolderEnabled(v: boolean): DocsView; setMimeTypes(m: string): DocsView }
interface PickerApi {
  DocsView: new (viewId: string) => DocsView; PickerBuilder: new () => PickerBuilder;
  ViewId: { DOCS: string }; Feature: { MULTISELECT_ENABLED: string }; Response: { ACTION: string }; Action: { PICKED: string; CANCEL: string };
}
declare global {
  interface Window { gapi?: { load(name: string, done: () => void): void }; google?: { picker?: PickerApi } }
}
const MIME = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,application/vnd.google-apps.folder";

function pickerApi(): Promise<PickerApi> {
  if (window.google?.picker) return Promise.resolve(window.google.picker);
  return new Promise((resolve, reject) => {
    const done = () => window.gapi!.load("picker", () => (window.google?.picker ? resolve(window.google.picker) : reject(new Error("Google Picker did not load."))));
    if (window.gapi) return done();
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js";
    script.onload = done;
    script.onerror = () => reject(new Error("Could not load Google Picker. Check your connection or ad blocker."));
    document.head.appendChild(script);
  });
}

/** Walks a connected drive. Picks a folder (automation) or a file (compose). */
export default function CloudBrowser({
  connectionId,
  platform,
  onFolder,
  onFile,
}: {
  connectionId: string;
  platform?: string;
  onFolder?: (id: string, path: string) => void;
  onFile?: (id: string) => void;
}) {
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [picked, setPicked] = useState(0);
  const { message, busy, run } = useAction();
  const google = platform === "gdrive";

  // drive.file: OmniStudio only sees what the user picks here, so picking is how files are added
  const choose = () => run(async () => {
    const [api, session] = await Promise.all([pickerApi(), request<{ token: string; key: string; app_id: string }>(`/api/social/cloud/${connectionId}/picker`)]);
    const view = new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(MIME);
    new api.PickerBuilder().addView(view).setOAuthToken(session.token).setDeveloperKey(session.key).setAppId(session.app_id)
      .enableFeature(api.Feature.MULTISELECT_ENABLED).setTitle("Choose photos, videos or folders for OmniStudio")
      .setCallback((data) => { if (data[api.Response.ACTION] === api.Action.PICKED) { setTrail([]); setPicked((n) => n + 1); } })
      .build().setVisible(true);
  });
  const folder = trail.length ? trail[trail.length - 1].id : "";
  const path = ["Home", ...trail.map((t) => t.name)].join(" / ");

  useEffect(() => { setTrail([]); }, [connectionId]);
  useEffect(() => {
    setItems([]);
    run(async () => {
      const data = await request<{ items: Item[] }>(
        `/api/social/cloud/${connectionId}/files?folder=${encodeURIComponent(folder)}`);
      setItems(data.items);
    });
  }, [connectionId, folder, picked, run]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate text-zinc-500">{path}</span>
        <span className="flex gap-1 shrink-0">
          {google && <Button disabled={busy} onClick={choose}>Choose from Google Drive</Button>}
          {trail.length > 0 && <Button onClick={() => setTrail(trail.slice(0, -1))}>Back</Button>}
          {onFolder && <Button variant="primary" onClick={() => onFolder(folder, path)}>Use this folder</Button>}
        </span>
      </div>
      <Notice message={message} />
      <ul className="max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-white/10 divide-y divide-zinc-100 dark:divide-white/5">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={!item.folder && !onFile}
              onClick={() => (item.folder ? setTrail([...trail, item]) : onFile?.(item.id))}
              className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs enabled:hover:bg-zinc-100 dark:enabled:hover:bg-white/5 enabled:cursor-pointer"
            >
              {item.folder ? <Folder className="w-3.5 h-3.5 text-amber-500" />
                : /\.(mp4|mov)$/i.test(item.name) ? <FileVideo className="w-3.5 h-3.5 text-sky-500" />
                : <ImageIcon className="w-3.5 h-3.5 text-emerald-500" />}
              <span className="truncate">{item.name}</span>
            </button>
          </li>
        ))}
        {!items.length && <li className="px-3 py-3 text-xs text-zinc-500">{busy ? "Loading..." : google && !trail.length
          ? "Nothing chosen yet. Press Choose from Google Drive: OmniStudio can only see the photos, videos and folders you pick, never the rest of your Drive."
          : "No folders or media files here."}</li>}
      </ul>
    </div>
  );
}
