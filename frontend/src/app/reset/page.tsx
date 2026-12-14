"use client";

import React, { useState } from "react";
import Link from "next/link";
import { request } from "@/lib/session";
import { Button, Notice, PasswordInput, useAction } from "@/components/hub/ui";

/** Opened from the reset email; the one-time token sits after the # so it never reaches server logs. */
export default function ResetPage() {
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const { message, busy, run } = useAction();

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form className="w-full max-w-sm space-y-3" onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await request("/api/auth/reset", "POST", { token: window.location.hash.slice(1), password });
          setDone(true);
        }, "Password changed. You can sign in now.");
      }}>
        <h1 className="text-center text-lg font-extrabold text-zinc-900 dark:text-white">Choose a new password</h1>
        {!done && (
          <>
            <PasswordInput aria-label="New password" placeholder="New password (10+ characters)" required minLength={10}
              autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button type="submit" variant="primary" className="w-full py-2.5" disabled={busy}>Change password</Button>
          </>
        )}
        <Notice message={message} />
        <p className="text-center text-xs"><Link className="underline" href="/login">Back to sign in</Link></p>
      </form>
    </div>
  );
}
