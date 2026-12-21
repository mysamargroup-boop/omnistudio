"use client";

import React from "react";
import { Eye, EyeOff } from "lucide-react";
import SocialIcon from "@/components/social/SocialIcons";
import ModernSelect from "@/components/ui/ModernSelect";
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

export function Card({ title, hint, children }: { title: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.02] p-4 sm:p-5 space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold text-zinc-900 dark:text-white">{title}</h2>
        {hint && <p className="text-xs text-zinc-500 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: [T, string][]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-2xl border border-zinc-200 bg-[var(--bg-secondary)] p-1.5 dark:border-white/10">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={active === key}
          onClick={() => onChange(key)}
          className={cn(
            "flex-auto rounded-xl px-3 py-2.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors",
            active === key ? "bg-emerald-700 text-white shadow-sm" : "text-zinc-600 dark:text-zinc-300 hover:bg-zinc-500/10"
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

const optionText = (node: React.ReactNode): string =>
  React.Children.toArray(node).map((part) => (typeof part === "string" || typeof part === "number" ? String(part) : "")).join("");

/** Same children and onChange shape as <select>, drawn as the studio's own dropdown. */
export function Select({ value, onChange, children, className, disabled, "aria-label": ariaLabel }: {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const options = React.Children.toArray(children).filter(React.isValidElement).map((child) => {
    const props = child.props as { value?: string | number; children?: React.ReactNode; "data-platform"?: string };
    const platform = props["data-platform"];
    return { value: String(props.value ?? optionText(props.children)), label: optionText(props.children),
      icon: platform ? function ProviderIcon() { return <SocialIcon platform={platform} size={20} />; } : undefined };
  });
  const compact = className?.includes("!w-auto");
  return (
    <ModernSelect
      size="lg"
      value={value}
      options={options}
      disabled={disabled}
      ariaLabel={ariaLabel}
      onChange={(next) => onChange({ target: { value: next } })}
      className={compact ? "!w-auto min-w-40" : undefined}
      popoverClassName="min-w-52"
    />
  );
}

export function PasswordInput({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = React.useState(false);
  return (
    <span className="relative block w-full">
      <input {...props} type={shown ? "text" : "password"} className={cn(inputClass, className, "pr-11")} />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer">
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </span>
  );
}
