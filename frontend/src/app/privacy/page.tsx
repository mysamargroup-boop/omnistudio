"use client";

import React from "react";
import Link from "next/link";
import { Shield, ArrowLeft, Lock, Database, Key, Server, Eye } from "lucide-react";


const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "mysamargroup@gmail.com";
export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-zinc-900 dark:text-zinc-100 p-6 md:p-12 font-jakarta">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header Navigation */}
        <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.06] pb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-mono text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>BACK TO STUDIO</span>
          </Link>
          <span className="text-[10px] font-mono text-zinc-400">EFFECTIVE: SEPTEMBER 2026</span>
        </div>

        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-mono text-emerald-600 dark:text-emerald-400 uppercase tracking-widest font-semibold">
            <Shield className="w-3 h-3" />
            <span>DATA CONFIDENTIALITY & SOVEREIGNTY</span>
          </div>
          <h1 className="text-3xl md:text-5xl font-heading font-extrabold text-zinc-950 dark:text-white tracking-tight">
            Privacy Policy
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
            OmniStudio AI is built as a personal, sovereign generative media suite. We respect your intellectual property, creative assets, and confidential credentials.
          </p>
        </div>

        {/* Core Principles */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#0d0d14] border border-black/[0.06] dark:border-white/[0.08] space-y-2 shadow-xs">
            <Lock className="w-5 h-5 text-sky-500" />
            <h3 className="text-sm font-bold font-heading text-zinc-900 dark:text-white">Zero Cloud Snooping</h3>
            <p className="text-xs text-zinc-500 leading-relaxed">
              Your API keys and generated media are stored directly in your private database (SQLite on our own server) and Cloudflare R2 bucket.
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#0d0d14] border border-black/[0.06] dark:border-white/[0.08] space-y-2 shadow-xs">
            <Key className="w-5 h-5 text-emerald-500" />
            <h3 className="text-sm font-bold font-heading text-zinc-900 dark:text-white">BYOK (Bring Your Own Keys)</h3>
            <p className="text-xs text-zinc-500 leading-relaxed">
              All AI model calls (OpenAI, Anthropic, ElevenLabs, Replicate) use your credentials. Requests go directly from your server to the provider.
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#0d0d14] border border-black/[0.06] dark:border-white/[0.08] space-y-2 shadow-xs">
            <Database className="w-5 h-5 text-cyan-500" />
            <h3 className="text-sm font-bold font-heading text-zinc-900 dark:text-white">Self-Hosted Isolation</h3>
            <p className="text-xs text-zinc-500 leading-relaxed">
              The application runs inside isolated Docker containers on your Hostinger Cloud VPS with strict token authentication and sandboxing.
            </p>
          </div>
        </div>

        {/* Detailed Sections */}
        <div className="space-y-6 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-sm font-bold font-heading text-zinc-950 dark:text-zinc-200 uppercase tracking-wider font-mono">
              1. Information We Collect and Process
            </h2>
            <p>
              We store your name, email and a hashed password. When you connect a social or cloud account, we store its access tokens encrypted and use them only to list your files (read-only) and to publish the posts you create or automate. Disconnecting an account deletes its tokens; ask the admin to delete your account and its files. We process prompts, image keyframes, audio scripts, and rendering settings solely for the purpose of executing the requested generative workflows.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold font-heading text-zinc-950 dark:text-zinc-200 uppercase tracking-wider font-mono">
              2. Storage of Generated Assets & Vault
            </h2>
            <p>
              All rendered media (MP4 videos, PNG images, WAV audio) are saved on your local host volume and synced with your designated Cloudflare R2 bucket. OmniStudio AI does not publish, train upon, or transmit your assets to any unauthorized third parties. You retain 100% full copyright and ownership over everything produced.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold font-heading text-zinc-950 dark:text-zinc-200 uppercase tracking-wider font-mono">
              3. Third-Party Neural Providers
            </h2>
            <p>
              When initiating requests to external providers (such as OpenAI, Replicate, or ElevenLabs), the prompt and source keyframes are transmitted securely over HTTPS under the respective provider’s API data privacy terms. These providers contractually state that API data is not used to train models.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold font-heading text-zinc-950 dark:text-zinc-200 uppercase tracking-wider font-mono">
              4. Asset Deletion & Trash Bin Retention
            </h2>
            <p>
              Assets moved to the Trash Bin remain recoverable until you trigger a Permanent Delete or Empty Trash action. Once purged, the underlying files are permanently unlinked from disk and removed from SQLite and Cloudflare R2.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold font-heading text-zinc-950 dark:text-zinc-200 uppercase tracking-wider font-mono">
              5. Connected Google, Meta, LinkedIn and Microsoft Accounts
            </h2>
            <p>
              Data received from these services is used only to show your connected accounts and files, publish what you ask us to publish, and show your own analytics. It is not sold, used for advertising, or used to train AI models. OmniStudio&apos;s use of information received from Google APIs adheres to the{" "}
              <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Google API Services User Data Policy</a>, including the Limited Use requirements. If you use an AI helper with your own key, the text you submit to it is sent to that AI provider.
            </p>
            <p>
              OmniStudio uses YouTube API Services. With your permission we read your channel name, videos and their public statistics to show your analytics, and we upload the videos you choose with the title and description you give. With Google Drive we only list and download photos and videos from the folders or files you choose, to post them; we never change or delete your Drive files. This data is stored only as long as you keep the account connected, is never shared with anyone except the platform you publish to, and is deleted when you disconnect. Google&apos;s handling of your data is described in the{" "}
              <a className="underline" href="https://www.google.com/policies/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a>.
              {" "}OmniStudio uses only essential cookies and browser storage to keep you signed in; no third parties serve ads or content in OmniStudio.
            </p>
            <p>
              If a business connects its WhatsApp number or switches on Instagram comment automation, we store the messages and comments it receives, the sender&apos;s name and number or username, and any enquiry details the sender gives, so the business can answer. When the automatic assistant is on, the recent messages of a chat are sent to the AI provider that business chose. Senders can write STOP to end automatic replies, and can ask the business to delete their chat.
            </p>
          </section>

          <section className="space-y-2" id="data-deletion">
            <h2 className="text-sm font-bold font-heading text-zinc-950 dark:text-zinc-200 uppercase tracking-wider font-mono">
              6. How to Delete Your Data
            </h2>
            <p>
              Open Social Hub, then Accounts, and press Disconnect: we cancel the login with the platform and delete that account&apos;s access tokens and stored data straight away. Disconnecting a WhatsApp number on the WhatsApp page also deletes its chats and leads. You can also remove OmniStudio&apos;s access to your Google account at any time on the{" "}
              <a className="underline" href="https://security.google.com/settings/security/permissions" target="_blank" rel="noreferrer">Google security settings page</a>, and from your Facebook, LinkedIn or Microsoft security settings. To delete your OmniStudio account and all its files, ask the admin of this site; deletion removes your profile, tokens, posts and uploads.
            </p>
            <p>
              Privacy questions or complaints: <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
