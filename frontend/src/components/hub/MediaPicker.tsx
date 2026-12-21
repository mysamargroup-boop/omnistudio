"use client";

import React, { useState } from "react";
import { request } from "@/lib/session";
import CloudBrowser from "@/components/hub/CloudBrowser";
import { inputClass, Select } from "@/components/hub/ui";
import { Connection, Media } from "@/components/hub/types";

export const ACCEPT = ".jpg,.jpeg,.png,.webp,.mp4,.mov,.mp3,.m4a,.wav";

/** Upload from the device or import from a connected drive; `onAdded` gets the stored file. */
export default function MediaPicker({ clouds, run, busy, onAdded }: {
  clouds: Connection[];
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
  busy: boolean;
  onAdded: (media: Media) => Promise<void> | void;
}) {
  const [source, setSource] = useState("");

  const upload = (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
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
      <input type="file" multiple accept={ACCEPT} className="text-xs" disabled={busy}
        onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
      {clouds.length > 0 && (
        <Select aria-label="Storage to import from" className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Import from a connected drive...</option>
          {clouds.map((c) => <option key={c.id} data-platform={c.platform} value={c.id}>{c.name}</option>)}
        </Select>
      )}
      {source && (
        <CloudBrowser connectionId={source} onFile={(fileId) => run(async () => {
          await onAdded(await request<Media>(`/api/social/cloud/${source}/import`, "POST", { file_id: fileId }));
        }, "Imported from cloud.")} />
      )}
    </div>
  );
}
