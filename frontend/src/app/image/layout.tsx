import type { Metadata } from "next";

export const metadata: Metadata = { title: "Image Studio · OmniStudio" };

export default function ImageLayout({ children }: { children: React.ReactNode }) {
  return children;
}
