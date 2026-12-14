import type { Metadata } from "next";

export const metadata: Metadata = { title: "Asset Vault · OmniStudio" };

export default function VaultLayout({ children }: { children: React.ReactNode }) {
  return children;
}
