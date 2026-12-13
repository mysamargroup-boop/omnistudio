"use client";

import React, { useEffect, useState } from "react";
import { Folder, FileVideo, ImageIcon } from "lucide-react";
import { request } from "@/lib/session";
import { Button, Notice, useAction } from "@/components/hub/ui";

interface Item { id: string; name: string; folder: boolean }

/** Walks a connected drive. Picks a folder (automation) or a file (compose). */
export default function CloudBrowser({
  connectionId,
  onFolder,
  onFile,
}: {
  connectionId: string;
  onFolder?: (id: string, path: string) => void;
  onFile?: (id: string) => void;
}) {
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const { message, busy, run } = useAction();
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
  }, [connectionId, folder, run]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate text-zinc-500">{path}</span>
        <span className="flex gap-1 shrink-0">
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
        {!items.length && <li className="px-3 py-3 text-xs text-zinc-500">{busy ? "Loading..." : "No folders or media files here."}</li>}
      </ul>
    </div>
  );
}
