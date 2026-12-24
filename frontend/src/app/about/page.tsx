import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "OmniStudio by Flairloop",
  description: "Create, edit, schedule and publish content to your own social accounts.",
};

const DOES = [
  ["Create and edit", "Make images and videos, trim and caption clips, and keep them in your own library."],
  ["Publish and schedule", "Post to the YouTube channel, Facebook Page, Instagram business account and LinkedIn profile you connect."],
  ["Understand performance", "Read the statistics of your own connected accounts to plan the next post."],
];

const GOOGLE_DATA = [
  ["Sign in with Google", "Your name and email address, only to identify your account."],
  ["YouTube", "Upload the videos you choose with your title and description (youtube.upload), and show your own channel's videos and statistics in Analytics (youtube.readonly)."],
  ["Google Drive (only files you pick)", "You choose photos, videos or folders in Google's own picker; we list and download only those to post them (drive.file). Nothing in your Drive is changed or deleted."],
];

/** Public home page: says what the app is and what it does with connected accounts, without signing in. */
export default function AboutPage() {
  const list = (items: string[][]) => (
    <ul className="space-y-3">
      {items.map(([title, text]) => (
        <li key={title} className="rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/[0.02] p-4">
          <h3 className="text-sm font-bold">{title}</h3>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{text}</p>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="mx-auto max-w-2xl space-y-8 px-5 py-12 text-zinc-900 dark:text-zinc-100">
      <header className="space-y-3">
        <h1 className="text-3xl font-extrabold">OmniStudio by Flairloop</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          A content studio for creators and small businesses: make a post once and publish it to your own accounts.
        </p>
        <Link href="/login" className="inline-block rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white">
          Sign in or request an account
        </Link>
      </header>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">What it does</h2>
        {list(DOES)}
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">How Google data is used</h2>
        {list(GOOGLE_DATA)}
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Data is never sold, used for advertising or used to train AI models. You can disconnect at any time.
        </p>
      </section>
      <footer className="text-sm">
        <Link href="/privacy" className="underline">Privacy policy</Link> · <Link href="/terms" className="underline">Terms of service</Link>
      </footer>
    </div>
  );
}
