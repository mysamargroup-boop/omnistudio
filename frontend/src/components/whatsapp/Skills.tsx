"use client";

import React, { useState } from "react";
import { Button, inputClass } from "@/components/hub/ui";

export interface Skill { id: string; name: string; when: string; steps: string; on: boolean }
export interface LibrarySkill { id: string; name: string; when: string; steps: string }

const MAX = 15;
const field = "block space-y-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300";

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-emerald-600" : "bg-zinc-300 dark:bg-white/15"}`}>
      <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
    </button>
  );
}

/** Playbooks the customer assistant follows. Changes are kept in the parent and saved with the other settings. */
export default function Skills({ skills, library, onChange }: { skills: Skill[]; library: LibrarySkill[]; onChange: (s: Skill[]) => void }) {
  const [open, setOpen] = useState<string>("");
  const unused = library.filter((l) => !skills.some((s) => s.id === l.id));
  const full = skills.length >= MAX;
  const update = (id: string, change: Partial<Skill>) => onChange(skills.map((s) => (s.id === id ? { ...s, ...change } : s)));
  const add = (skill: Skill) => { onChange([...skills, skill]); setOpen(skill.id); };

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {skills.map((s) => (
          <li key={s.id} className={`rounded-xl border transition-colors ${s.on ? "border-emerald-600/30 bg-emerald-500/[0.04]" : "border-zinc-200 dark:border-white/10"}`}>
            <div className="flex items-center gap-3 p-3">
              <Switch on={s.on} label={`Use ${s.name || "this skill"}`} onChange={(on) => update(s.id, { on })} />
              <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? "" : s.id)}>
                <b className={`block truncate text-sm ${s.on ? "" : "text-zinc-500"}`}>{s.name || "New skill"}</b>
                <span className="block truncate text-[11px] text-zinc-500">{s.when || "Say when it should be used"}</span>
              </button>
              <span aria-hidden className={`text-zinc-400 transition-transform ${open === s.id ? "rotate-180" : ""}`}>▾</span>
            </div>
            {open === s.id && (
              <div className="space-y-2 border-t border-zinc-200 p-3 dark:border-white/10">
                <label className={field}>Name
                  <input className={inputClass} maxLength={60} value={s.name} placeholder="Wedding package enquiry" onChange={(e) => update(s.id, { name: e.target.value })} />
                </label>
                <label className={field}>Use it when
                  <input className={inputClass} maxLength={300} value={s.when} placeholder="They ask about wedding shoots" onChange={(e) => update(s.id, { when: e.target.value })} />
                </label>
                <label className={field}>Steps to follow
                  <textarea className={`${inputClass} font-mono text-xs leading-relaxed`} rows={6} maxLength={1500} value={s.steps}
                    placeholder={"1. Ask the wedding date and city\n2. Share the 3 packages from the facts\n3. Ask for their name and hand over to the team"}
                    onChange={(e) => update(s.id, { steps: e.target.value })} />
                </label>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-500">{s.steps.length}/1500</span>
                  <Button variant="danger" onClick={() => onChange(skills.filter((x) => x.id !== s.id))}>Remove skill</Button>
                </div>
              </div>
            )}
          </li>
        ))}
        {!skills.length && <li className="rounded-xl border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500 dark:border-white/15">No skills yet. The assistant still answers from the facts.</li>}
      </ul>

      {unused.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Ready-made skills</p>
          <div className="flex flex-wrap gap-1.5">
            {unused.map((l) => (
              <button key={l.id} type="button" disabled={full} title={l.when} onClick={() => add({ ...l, on: true })}
                className="cursor-pointer rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-semibold hover:border-emerald-600 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:hover:text-emerald-400">
                + {l.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button disabled={full} onClick={() => add({ id: `custom_${Date.now().toString(36)}`, name: "", when: "", steps: "", on: true })}>Write your own skill</Button>
        <span className="text-[11px] text-zinc-500">{skills.length}/{MAX}</span>
      </div>
    </div>
  );
}
