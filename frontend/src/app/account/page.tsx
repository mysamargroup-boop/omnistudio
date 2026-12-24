"use client";

import AiKeys from "@/components/hub/AiKeys";
import React, { useState, useSyncExternalStore } from "react";
import { useAuth } from "@/context/AuthContext";
import { request, setToken } from "@/lib/session";
import { Button, Card, Notice, useAction, PasswordInput } from "@/components/hub/ui";

function onHashChange(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

export default function AccountPage() {
  // read after mount too: on an in-app link the hash is set only after the first render
  const hash = useSyncExternalStore(onHashChange, () => location.hash, () => "");
  const [chosen,setSection] = useState("");
  const section = chosen || (hash==="#keys" ? "AI keys" : "Profile");
  const { user } = useAuth();
  const [form, setForm] = useState({ current_password: "", new_password: "" });
  const { message, busy, run } = useAction();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await request<{ access_token: string }>("/api/accounts/password", "POST", form);
      setToken(data.access_token);
      setForm({ current_password: "", new_password: "" });
    }, "Password changed. Other devices have been signed out.");
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <h1 className="text-2xl font-extrabold">Account settings</h1>
      <div className="grid items-start gap-5 md:grid-cols-[200px_1fr]">
        <nav className="flex flex-wrap gap-2 md:flex-col">{["Profile","Security","AI keys"].map(name=>
          <Button key={name} variant={section===name?"primary":undefined} onClick={()=>setSection(name)}>{name}</Button>)}</nav>
        <div className="min-w-0 space-y-4">
        {section==="Profile" && <Card title={user?.name || "My account"} hint={user?.email}>
          <p className="text-sm capitalize">Role · {user?.role}</p>
          <p className="text-sm">Local time zone · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
          <Button onClick={()=>setSection("Security")}>Change password</Button>
        </Card>}
        {section==="AI keys" && <AiKeys/>}
        {section==="Security" && <Card title="Change password" hint="Other devices will be signed out.">
        <form onSubmit={submit} className="space-y-3">
          <PasswordInput aria-label="Current password" placeholder="Current password" required autoComplete="current-password"
            value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} />
          <PasswordInput aria-label="New password (at least 10 characters)" placeholder="New password (at least 10 characters)" required minLength={10}
            autoComplete="new-password" value={form.new_password}
            onChange={(e) => setForm({ ...form, new_password: e.target.value })} />
          <Button type="submit" variant="primary" disabled={busy}>Change password</Button>
        </form>
        <Notice message={message} />
      </Card>}
        </div>
      </div>
    </div>
  );
}
