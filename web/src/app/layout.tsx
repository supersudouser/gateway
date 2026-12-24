import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

const siteUrl = process.env.AUTH_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "Ladon Cloud",
  title: {
    default: "Ladon Cloud",
    template: "%s · Ladon Cloud",
  },
  description:
    "Ladon Cloud is an AI security gateway that scans every LLM request for PII, secrets, and prompt injection before it reaches the provider, with hosted controls for keys, policies, budgets, and metadata-only audit logs.",
  openGraph: {
    type: "website",
    siteName: "Ladon Cloud",
    title: "Ladon Cloud — AI Security Gateway for LLM Apps",
    description:
      "Every LLM request passes a security checkpoint: PII/secrets redaction or blocking, always-on prompt-injection protection, and metadata-only audit logs.",
  },
  twitter: {
    card: "summary",
    title: "Ladon Cloud — AI Security Gateway for LLM Apps",
    description:
      "Every LLM request passes a security checkpoint: PII/secrets redaction or blocking, always-on prompt-injection protection, and metadata-only audit logs.",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
