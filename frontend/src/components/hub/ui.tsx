"use client";

import React from "react";
import { cn } from "@/lib/utils";

export const inputClass =
  "w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.04] px-3 py-2 text-sm outline-none focus:border-emerald-500";

export function Button({
  variant = "secondary",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "rounded-xl px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
        variant === "primary" && "bg-emerald-600 text-white hover:bg-emerald-500",
        variant === "secondary" && "border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06]",
        variant === "danger" && "text-rose-600 dark:text-rose-400 hover:bg-rose-500/10",
        className
      )}
    />
  );
}

export function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.02] p-4 sm:p-5 space-y-3">
      <div>
        <h2 className="text-sm font-bold text-zinc-900 dark:text-white">{title}</h2>
        {hint && <p className="text-xs text-zinc-500 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: [T, string][]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-200 dark:border-white/10">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={cn(
            "px-3.5 py-2 text-xs font-bold whitespace-nowrap border-b-2 -mb-px cursor-pointer",
            active === key ? "border-emerald-500 text-zinc-900 dark:text-white" : "border-transparent text-zinc-500"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Notice({ message }: { message: { text: string; error?: boolean } | null }) {
  if (!message) return null;
  return (
    <p
      role="status"
      className={cn(
        "rounded-xl px-3 py-2 text-xs whitespace-pre-line",
        message.error ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
      )}
    >
      {message.text}
    </p>
  );
}

/** Runs an action and reports its result in a Notice. */
export function useAction() {
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const run = React.useCallback(async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (success) setMessage({ text: success });
      return true;
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Something went wrong", error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { message, setMessage, busy, run };
}
