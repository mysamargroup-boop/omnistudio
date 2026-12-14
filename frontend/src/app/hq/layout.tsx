import type { Metadata } from "next";

export const metadata: Metadata = { title: "Admin · OmniStudio" };

export default function HqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
