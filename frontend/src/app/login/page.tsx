"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import OmniLogo from "@/components/ui/OmniLogo";
import { Button, Notice, Tabs, inputClass, useAction } from "@/components/hub/ui";

export default function LoginPage() {
  const router = useRouter();
  const { isAuthenticated, loading, login, register, can } = useAuth();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "", setup_code: "" });
  const [showSetup, setShowSetup] = useState(false);
  const { message, setMessage, busy, run } = useAction();

  useEffect(() => {
    if (!loading && isAuthenticated) router.replace(can("studio.*") ? "/" : "/social");
  }, [loading, isAuthenticated, can, router]);

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === "signin") await login(form.email, form.password);
      else setMessage({ text: await register(form) });
    });
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center gap-2">
          <OmniLogo size={40} />
          <h1 className="text-xl font-extrabold text-zinc-900 dark:text-white">OmniStudio</h1>
          <p className="text-xs text-zinc-500">Create once, publish everywhere.</p>
        </div>
        <Tabs
          tabs={[["signin", "Sign in"], ["register", "Create account"]]}
          active={mode}
          onChange={(m) => { setMode(m); setMessage(null); }}
        />
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <input className={inputClass} placeholder="Your name" required autoComplete="name" {...field("name")} />
          )}
          <input className={inputClass} type="email" placeholder="Email" required autoComplete="email" {...field("email")} />
          <input
            className={inputClass}
            type="password"
            placeholder={mode === "register" ? "Password (at least 10 characters)" : "Password"}
            required
            minLength={mode === "register" ? 10 : undefined}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            {...field("password")}
          />
          {mode === "register" && (
            showSetup ? (
              <input className={inputClass} type="password" placeholder="Server setup code (admin only)" {...field("setup_code")} />
            ) : (
              <button type="button" className="text-[11px] text-zinc-500 underline cursor-pointer" onClick={() => setShowSetup(true)}>
                I am the admin and have a setup code
              </button>
            )
          )}
          <Button type="submit" variant="primary" className="w-full py-2.5" disabled={busy}>
            {busy ? "Please wait..." : mode === "signin" ? "Sign in" : "Request account"}
          </Button>
        </form>
        <Notice message={message} />
        {mode === "register" && (
          <p className="text-[11px] text-zinc-500 text-center">The admin must approve new accounts before they can sign in.</p>
        )}
        <p className="text-[11px] text-zinc-500 text-center">
          <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link>
        </p>
      </div>
    </div>
  );
}
