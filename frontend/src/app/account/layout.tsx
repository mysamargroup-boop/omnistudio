import type { Metadata } from "next";

export const metadata: Metadata = { title: "My Account · OmniStudio" };

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
