"use client";

import React, { useState } from "react";
import { request } from "@/lib/session";
import CloudBrowser from "@/components/hub/CloudBrowser";
import { inputClass, Select } from "@/components/hub/ui";
import { Connection, Media } from "@/components/hub/types";

export const ACCEPT = ".jpg,.jpeg,.png,.webp,.mp4,.mov,.mp3,.m4a,.wav";

/** Upload from the device or import from a connected drive; `onAdded` gets the stored file. */
export default function MediaPicker({ clouds, run, busy, onAdded, onLocal }: {
  clouds: Connection[];
  onLocal?: (file:File)=>void;
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
  busy: boolean;
  onAdded: (media: Media) => Promise<void> | void;
}) {
  const [source, setSource] = useState("");

  const upload = (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    if (onLocal) {
      if (!/\.(jpg|jpeg|png|webp|mp4|mov)$/i.test(list[0].name) || list[0].size > 500*1024**2 || !list[0].size) {
        void run(async()=>{throw new Error("Select a photo or video up to 500 MB.")});
        return;
      }
      onLocal(list[0]);
      return;
    }
    run(async () => {
      for (const file of list) {
        const body = new FormData();
        body.append("file", file);
        await onAdded(await request<Media>("/api/social/media", "POST", body));
      }
    }, list.length > 1 ? `${list.length} files uploaded.` : "File uploaded.");
  };

  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-emerald-600/45 bg-emerald-500/5 px-2 py-4 text-center text-sm hover:bg-emerald-500/10 focus-within:ring-2"
        onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)upload(e.dataTransfer.files)}}>
        <strong className="text-emerald-700 dark:text-emerald-400">↑ Upload from device</strong>
        <span className="mt-1 text-xs text-zinc-500">{onLocal?"Drop a photo or video · 500 MB max":"Drop media here or choose files"}</span>
        <input type="file" multiple={!onLocal} accept={onLocal?".jpg,.jpeg,.png,.webp,.mp4,.mov":ACCEPT} className="sr-only" disabled={busy}
          onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
      </label>
      {clouds.length > 0 && (
        <Select aria-label="Storage to import from" className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Import from a connected drive...</option>
          {clouds.map((c) => <option key={c.id} data-platform={c.platform} value={c.id}>{c.name}</option>)}
        </Select>
      )}
      {source && (
        <CloudBrowser connectionId={source} platform={clouds.find((c) => c.id === source)?.platform} onFile={(fileId) => run(async () => {
          await onAdded(await request<Media>(`/api/social/cloud/${source}/import`, "POST", { file_id: fileId }));
        }, "Imported from cloud.")} />
      )}
    </div>
  );
}
