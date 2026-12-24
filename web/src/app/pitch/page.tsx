import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Pitch",
  description:
    "Ladon Cloud is an AI security gateway that scans every LLM request for PII, secrets, and prompt injection before it reaches the provider, with a hosted dashboard for keys, policies, budgets, and metadata-only audit logs.",
  openGraph: {
    type: "website",
    siteName: "Ladon Cloud",
    title: "Ladon Cloud — AI Security Gateway for LLM Apps",
    description:
      "Every LLM request passes a security checkpoint: PII/secrets redaction or blocking, always-on prompt-injection protection, provider routing, budgets, loop protection, and metadata-only audit logs.",
  },
};

const STACK = [
  ["Gateway", "FastAPI, LiteLLM, structured logging"],
  ["DLP", "Microsoft Presidio + spaCy, custom secret recognizers"],
  ["Cloud app", "Next.js App Router, TypeScript, Tailwind CSS"],
  ["Data", "PostgreSQL (Prisma), Upstash Redis"],
  ["Hosting", "Vercel (web), Railway (gateway + private Presidio), Neon + Upstash"],
];

const LIVE_TODAY = [
  "Email/password auth with server-side sessions and organizations, teams, projects, and RBAC.",
  "Gateway API keys: create, rotate, revoke; raw key shown once, stored as HMAC-SHA256 with a server-side pepper.",
  "Provider credentials encrypted at rest with AES-256-GCM; masked previews only in the UI; one credential per provider per project.",
  "Per-project DLP policy: redact or block, configurable confidence threshold and entity list; prompt injection is always blocked.",
  "OpenAI-compatible gateway endpoint with streaming, eight providers, fail-closed DLP, and per-key rate limiting.",
  "Cloud-mode request budgets (hourly/daily/monthly) and recursive loop protection backed by Redis.",
  "Metadata-only audit explorer with filtering/export, usage dashboard, and provider/Presidio health visibility.",
  "Self-hosted mode still works from YAML config; cloud mode is additive and DB-backed.",
];

const TRUST = [
  {
    title: "Fail-closed security",
    body: "If Presidio is unavailable, the gateway blocks the request instead of forwarding it unscanned.",
  },
  {
    title: "Prompt injection always on",
    body: "No project policy can disable prompt-injection detection or allow an injection attempt upstream.",
  },
  {
    title: "No raw prompts stored",
    body: "Audit events carry metadata only: outcome, status, detections, entity types, latencies, and IDs. No prompts, responses, or PII values.",
  },
  {
    title: "Secrets never reach the browser",
    body: "Provider keys are server-only and encrypted at rest; gateway keys are hashed, masked, and shown once at creation.",
  },
];

const ROADMAP = [
  "Expand provider/model support and richer dashboard analytics.",
  "Improve onboarding, docs, and team collaboration flows.",
  "Add open-source SDK examples and integration guides.",
  "Future extension points: SSO/SAML, SIEM connectors, billing (not implemented today).",
];

export default function PitchPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="text-sm font-semibold tracking-tight text-white">
            Ladon <span className="text-cyan-400">Cloud</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="hidden rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white sm:inline-block"
            >
              Home
            </Link>
            <Link
              href="/login"
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-cyan-500 px-3 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              Try it
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-12 px-4 py-12 sm:px-6 sm:py-16">
        <section>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
            Huawei ICT Competition · Innovation Track · Southern Africa
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
            Ladon Cloud
          </h1>
          <p className="mt-3 max-w-3xl text-lg leading-relaxed text-slate-300">
            An AI security gateway that sits between applications and LLM
            providers, enforcing PII/secret protection and prompt-injection
            blocking on every request, with a hosted cloud platform to manage and
            observe it.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href="https://ladon-cloud.vercel.app"
              className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              Live MVP: ladon-cloud.vercel.app
            </a>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Team of two at FUTMinna — currently looking for a third teammate to
            build with us.
          </p>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
              Problem
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Teams are putting LLMs into products while sending user data,
              secrets, and untrusted text straight to providers. Prompt injection
              can hijack model behavior, PII can leak into logs or third-party
              systems, and agent loops can burn budgets fast. Most apps have no
              consistent enforcement point, audit trail, or per-project controls.
            </p>
          </article>
          <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
              Solution
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Ladon Cloud is an OpenAI-compatible security gateway placed directly
              in the request path. Applications swap their provider base URL for
              the gateway and authenticate with a project key. The gateway
              enforces policy in real time, routes clean requests upstream with
              the project&apos;s encrypted provider credential, and emits
              metadata-only audit events to the hosted dashboard.
            </p>
          </article>
        </section>

        <section>
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            How it works
          </h2>
          <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="space-y-2 font-mono text-[11px] leading-relaxed text-slate-300 sm:text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                Client app → POST /v1/chat/completions
              </div>
              <div className="text-center text-slate-600">↓</div>
              <div className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-cyan-200">
                Ladon Gateway
                <span className="mt-1 block text-slate-300">
                  key auth → loop protection → request budget → DLP scan →
                  redact/block → provider routing
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                  Presidio → PII, secrets, prompt injection
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                  Postgres + Redis → policy, keys, budgets, loops
                </div>
              </div>
              <div className="text-center text-slate-600">↓</div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                LLM provider (Groq, OpenAI, Anthropic, Gemini, Together,
                Mistral, DeepInfra, xAI)
              </div>
              <div className="text-center text-slate-600">↓</div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-slate-400">
                Metadata-only audit events + usage counters → cloud dashboard
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
              What exists today
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-300">
              {LIVE_TODAY.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
          <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
              Security & trust design
            </h2>
            <div className="mt-3 space-y-4">
              {TRUST.map((item) => (
                <div key={item.title}>
                  <h3 className="text-sm font-medium text-slate-100">{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </article>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
              Tech stack
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              {STACK.map(([label, value]) => (
                <div key={label} className="flex gap-3">
                  <dt className="w-24 shrink-0 text-xs font-medium text-slate-500">
                    {label}
                  </dt>
                  <dd className="text-xs leading-relaxed text-slate-300">{value}</dd>
                </div>
              ))}
            </dl>
          </article>
          <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
              Next steps
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-300">
              {ROADMAP.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              Current scope is deliberately focused: billing/subscriptions,
              SSO/SAML/SCIM, SIEM connectors, and hybrid VPC agents are not part
              of this version.
            </p>
          </article>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400">
            Team & status
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            We are a team of <strong className="text-white">two</strong>{" "}
            students at FUTMinna building Ladon Cloud for the Huawei ICT
            Competition (Innovation Track, Southern Africa). The MVP is deployed
            and live at{" "}
            <a
              href="https://ladon-cloud.vercel.app"
              className="font-medium text-cyan-400 hover:text-cyan-300"
            >
              https://ladon-cloud.vercel.app
            </a>
            . We are looking for a <strong className="text-white">third teammate</strong>{" "}
            — backend, security/DLP, frontend, or infrastructure — to help build
            and take it further.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-800/70">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>Ladon Cloud — AI security gateway and hosted control plane.</p>
          <nav className="flex flex-wrap items-center gap-4">
            <Link href="/" className="transition hover:text-slate-300">
              Home
            </Link>
            <Link href="/login" className="transition hover:text-slate-300">
              Sign in
            </Link>
            <Link href="/signup" className="transition hover:text-slate-300">
              Try it free
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
