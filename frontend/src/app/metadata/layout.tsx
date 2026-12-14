import type { Metadata } from "next";

export const metadata: Metadata = { title: "Metadata Cleaner · OmniStudio" };

export default function MetadataLayout({ children }: { children: React.ReactNode }) {
  return children;
}
