import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LandingPage } from "@/components/marketing/landing-page";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI security gateway for LLM apps",
  description:
    "Ladon Cloud sits between your app and LLM providers, scanning every request for PII, secrets, and prompt injection before it reaches the model. Manage gateway keys, provider credentials, DLP policy, budgets, and metadata-only audit logs from one dashboard.",
  openGraph: {
    type: "website",
    siteName: "Ladon Cloud",
    title: "Ladon Cloud — AI Security Gateway for LLM Apps",
    description:
      "Every LLM request passes a security checkpoint: PII/secrets redaction or blocking, always-on prompt-injection protection, provider routing, budgets, loop protection, and metadata-only audit logs.",
  },
  twitter: {
    card: "summary",
    title: "Ladon Cloud — AI Security Gateway for LLM Apps",
    description:
      "Every LLM request passes a security checkpoint: PII/secrets redaction or blocking, always-on prompt-injection protection, and metadata-only audit logs.",
  },
};

export default async function HomePage() {
  const session = await auth();
  if (session?.user?.id) {
    redirect("/overview");
  }

  return <LandingPage />;
}
