"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface Setup { available: boolean; app_id: string; config_id: string; api_version: string }
export interface SignupResult { code: string; waba_id: string; phone_number_id: string; coexist: boolean }

interface FacebookSdk {
  init: (options: object) => void;
  login: (done: (reply: { authResponse?: { code?: string } | null }) => void, options: object) => void;
}
declare global {
  interface Window { FB?: FacebookSdk; fbAsyncInit?: () => void }
}

/** Only Meta's own windows may tell us which number was chosen. */
function fromFacebook(origin: string) {
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "https:" && (hostname === "facebook.com" || hostname.endsWith(".facebook.com"));
  } catch {
    return false;
  }
}

/**
 * Meta's "Embedded Signup" window. It returns two things on separate channels: a one-time code (login callback)
 * and the chosen account ids (window message). Both are needed, in either order.
 */
export function useSignup(setup: Setup | null, onDone: (result: SignupResult) => void, onProblem: (text: string) => void) {
  const [ready, setReady] = useState(false);
  const attempt = useRef<{ code?: string; ids?: { waba_id: string; phone_number_id: string }; coexist: boolean; closed?: boolean } | null>(null);
  const handlers = useRef({ onDone, onProblem });
  useEffect(() => { handlers.current = { onDone, onProblem }; });

  const finish = useCallback(() => {
    const current = attempt.current;
    if (!current?.code || !current.ids) return;
    attempt.current = null;
    handlers.current.onDone({ code: current.code, ...current.ids, coexist: current.coexist });
  }, []);

  useEffect(() => {
    // loaded early: the popup must open directly on the click, or the browser blocks it
    if (!setup?.available) return;
    const start = () => {
      window.FB?.init({ appId: setup.app_id, autoLogAppEvents: true, xfbml: false, version: setup.api_version });
      setReady(true);
    };
    if (window.FB) { start(); return; }
    window.fbAsyncInit = start;
    if (!document.getElementById("facebook-sdk")) {
      const script = document.createElement("script");
      script.id = "facebook-sdk";
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      script.onerror = () => handlers.current.onProblem("Facebook's sign-in script was blocked. Turn off the ad blocker for this site and reload.");
      document.body.appendChild(script);
    }
  }, [setup]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!attempt.current || !fromFacebook(event.origin) || typeof event.data !== "string") return;
      let message: { type?: string; event?: string; data?: Record<string, string> };
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type !== "WA_EMBEDDED_SIGNUP") return;
      if (message.event?.startsWith("FINISH")) {
        if (!message.data?.waba_id) return;
        attempt.current.ids = { waba_id: String(message.data.waba_id), phone_number_id: String(message.data.phone_number_id ?? "") };
        attempt.current.coexist = message.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING";
        finish();
      } else if (message.event === "CANCEL" || message.event === "ERROR") {
        attempt.current = null;
        handlers.current.onProblem(message.data?.error_message || "The WhatsApp window was closed before it finished. Nothing was connected.");
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [finish]);

  const open = (coexist: boolean) => {
    if (!setup || !window.FB) return;
    const mine = { coexist };
    attempt.current = mine;
    window.FB.login((reply) => {
      if (attempt.current !== mine) return;
      const code = reply.authResponse?.code;
      if (!code) {
        attempt.current = null;
        handlers.current.onProblem("The WhatsApp window was closed before it finished. Nothing was connected.");
        return;
      }
      attempt.current.code = code;
      finish();
      window.setTimeout(() => {
        if (attempt.current !== mine) return;
        attempt.current = null;
        handlers.current.onProblem("Meta did not say which number was chosen. Please connect again.");
      }, 15000);
    }, {
      config_id: setup.config_id, response_type: "code", override_default_response_type: true,
      extras: coexist ? { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" } : { setup: {} },
    });
  };
  return { ready, open };
}
