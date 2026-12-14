import type { Metadata } from "next";

export const metadata: Metadata = { title: "Video Editor · OmniStudio" };

export default function EditorLayout({ children }: { children: React.ReactNode }) {
  return children;
}
