"use client";

import SocialIcon from "@/components/social/SocialIcons";
import { landingPage } from "@/lib/access";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { ApiError, request, setToken } from "@/lib/session";
import OmniLogo from "@/components/ui/OmniLogo";
import { Button, Notice, Tabs, inputClass, useAction, PasswordInput } from "@/components/hub/ui";

export default function LoginPage() {
  const router = useRouter();
  const { isAuthenticated, loading, login, register, refresh, can } = useAuth();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "", code: "" });
  const [needsCode, setNeedsCode] = useState(false);
  const [google, setGoogle] = useState(false);
  const { message, setMessage, busy, run } = useAction();
  const forgot = () => {
    if (!form.email) return setMessage({ text: "Type your email above, then press Forgot password.", error: true });
    let reply = "";
    run(async () => {
      reply = (await request<{ message: string }>("/api/auth/forgot", "POST", { email: form.email })).message;
    }).then((ok) => ok && setMessage({ text: reply }));
  };

  useEffect(() => {
    if (!loading && isAuthenticated) router.replace(landingPage(can));
  }, [loading, isAuthenticated, can, router]);

  useEffect(() => {
    request<{ google: boolean }>("/api/auth/options").then((o) => setGoogle(o.google)).catch(() => {});
  }, []);

  // Google's popup reports back through our own callback page.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.source !== "omnistudio-oauth") return;
      if (event.data.token) {
        setToken(event.data.token);
        refresh();
      } else {
        setMessage({ text: event.data.message, error: !event.data.ok });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [refresh, setMessage]);

  const googleSignIn = () => {
    const popup = window.open("about:blank", "omnistudio-google", "width=500,height=650");
    run(async () => {
      try {
        const data = await request<{ url: string }>("/api/auth/google/start", "POST");
        if (!popup) throw new Error("Please allow popups for this site and try again.");
        popup.location.href = data.url;
      } catch (err) {
        popup?.close();
        throw err;
      }
    });
  };

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === "register") {
        setMessage({ text: await register({ name: form.name, email: form.email, password: form.password, setup_code: "" }) });
        return;
      }
      try {
        await login(form.email, form.password, form.code);
      } catch (err) {
        if (err instanceof ApiError && err.status === 428) setNeedsCode(true);
        throw err;
      }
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
        {google && (
          <Button className="w-full py-3 flex items-center justify-center gap-2" disabled={busy} onClick={googleSignIn}><SocialIcon platform="google" showBg={false} />Continue with Google</Button>
        )}
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <input aria-label="Your name" className={inputClass} placeholder="Your name" required autoComplete="name" {...field("name")} />
          )}
          <input aria-label="Email" className={inputClass} type="email" placeholder="Email" required autoComplete="email" {...field("email")} />
          <PasswordInput aria-label={mode === "register" ? "Password (at least 10 characters)" : "Password"}
           
           
            placeholder={mode === "register" ? "Password (at least 10 characters)" : "Password"}
            required
            minLength={mode === "register" ? 10 : undefined}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            {...field("password")}
          />
          {mode === "signin" && needsCode && (
            <input aria-label="Activation code from your email" className={inputClass} placeholder="Activation code from your email" autoComplete="one-time-code" required {...field("code")} />
          )}
          <Button type="submit" variant="primary" className="w-full py-2.5" disabled={busy}>
            {busy ? "Please wait..." : mode === "signin" ? "Sign in" : "Request account"}
          </Button>
        </form>
        {mode === "signin" && (
          <button type="button" className="block mx-auto text-xs text-zinc-500 underline cursor-pointer" disabled={busy} onClick={forgot}>
            Forgot password?
          </button>
        )}
        <Notice message={message} />
        {mode === "register" && (
          <p className="text-[11px] text-zinc-500 text-center">The admin must approve new accounts before they can sign in.</p>
        )}
        <p className="text-[11px] text-zinc-500 text-center">
          <Link href="/about" className="underline">About</Link> · <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link>
        </p>
      </div>
    </div>
  );
}
