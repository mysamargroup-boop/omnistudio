"use client";

import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { request, setToken } from "@/lib/session";
import { Button, Card, Notice, inputClass, useAction } from "@/components/hub/ui";

export default function AccountPage() {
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
    <div className="max-w-md space-y-4">
      <h1 className="sr-only">My account</h1>
      <Card title="My account" hint={`${user?.email} · ${user?.role}`}>
        <form onSubmit={submit} className="space-y-3">
          <input aria-label="Current password" className={inputClass} type="password" placeholder="Current password" required autoComplete="current-password"
            value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} />
          <input aria-label="New password (at least 10 characters)" className={inputClass} type="password" placeholder="New password (at least 10 characters)" required minLength={10}
            autoComplete="new-password" value={form.new_password}
            onChange={(e) => setForm({ ...form, new_password: e.target.value })} />
          <Button type="submit" variant="primary" disabled={busy}>Change password</Button>
        </form>
        <Notice message={message} />
      </Card>
    </div>
  );
}
