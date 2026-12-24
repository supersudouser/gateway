import Link from "next/link";

const GATEWAY_URL = "https://gateway-production-f7a73f1b.up.railway.app";

const PROVIDERS = [
  "Groq",
  "OpenAI",
  "Anthropic",
  "Gemini",
  "Together",
  "Mistral",
  "DeepInfra",
  "xAI",
];

const FLOW_STEPS = [
  {
    step: "01",
    title: "Point your app at the gateway",
    description:
      "Use our OpenAI-compatible endpoint instead of calling a provider directly. Authenticate with a project gateway key (gate_live_...).",
  },
  {
    step: "02",
    title: "Policy is enforced in the request path",
    description:
      "Every request runs through auth, loop protection, request budget, and a Presidio-powered DLP scan before it can reach an LLM.",
  },
  {
    step: "03",
    title: "Detected data is redacted or blocked",
    description:
      "Choose whether PII and secrets are redacted and forwarded, or rejected outright. Prompt injection is always blocked. DLP failures fail closed.",
  },
  {
    step: "04",
    title: "Routed upstream, observed in the dashboard",
    description:
      "Clean requests are routed to your project's provider with its encrypted credential. Metadata-only audit events and usage counters appear live.",
  },
];

const FEATURES = [
  {
    title: "PII & secret protection",
    description:
      "Detects personal data, API keys, cloud credentials, private keys, and tokens with Presidio plus custom recognizers. Redact or block per project.",
  },
  {
    title: "Prompt-injection blocking",
    description:
      "Prompt-injection detection is always on and cannot be disabled by project policy. Suspicious requests never reach the upstream model.",
  },
  {
    title: "OpenAI-compatible proxy",
    description:
      "One /v1/chat/completions endpoint with streaming support across eight providers, with per-project provider credentials and default models.",
  },
  {
    title: "Keys & credential security",
    description:
      "Gateway keys are shown once and stored as HMAC hashes. Provider API keys are encrypted at rest with AES-256-GCM and only shown masked.",
  },
  {
    title: "Budgets & loop protection",
    description:
      "Cap requests per hour, day, or month and stop runaway recursive agent loops before they burn budget or provider spend.",
  },
  {
    title: "Metadata-only audit & usage",
    description:
      "Filter and export audit events, track blocks, redactions, detections, latency, and service health without storing prompts or PII values.",
  },
];

const QUICKSTART_STEPS = [
  {
    title: "Create an account and project",
    description: "Sign up, create an organization, and add a project.",
  },
  {
    title: "Connect a provider",
    description:
      "In Providers, save your provider's own API key and default model. Groq has a free tier; use openai/gpt-oss-120b.",
  },
  {
    title: "Create a gateway key",
    description:
      "In API keys, create a gate_live_... key. It is displayed once, so copy it somewhere safe.",
  },
  {
    title: "Send a chat completion request",
    description:
      "Call the gateway with Authorization: Bearer plus x-provider. Your app never talks to the provider directly.",
  },
  {
    title: "Watch Audit and Overview",
    description:
      "Each request creates a metadata-only audit event and updates the project usage dashboard.",
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="text-sm font-semibold tracking-tight text-white">
            Ladon <span className="text-cyan-400">Cloud</span>
          </Link>
          <nav className="hidden items-center gap-6 text-sm text-slate-400 md:flex">
            <a href="#how-it-works" className="transition hover:text-slate-100">
              How it works
            </a>
            <a href="#features" className="transition hover:text-slate-100">
              Features
            </a>
            <a href="#quickstart" className="transition hover:text-slate-100">
              Quickstart
            </a>
            <Link href="/pitch" className="transition hover:text-slate-100">
              Pitch
            </Link>
          </nav>
          <div className="flex items-center gap-2">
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
              Try it free
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(6,182,212,0.14),transparent_55%)]" />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-24">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                AI security gateway · Cloud control plane
              </p>
              <h1 className="mt-4 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                Put a security checkpoint in front of every LLM request.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300">
                <strong className="font-semibold text-white">Ladon Cloud</strong>{" "}
                is a security gateway that sits between your application and LLM
                providers. Every request is authenticated, checked against your
                project policy, scanned for PII, secrets, and prompt injection,
                then routed upstream. The cloud dashboard is where teams manage
                keys, provider credentials, policies, budgets, and metadata-only
                audit logs.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/signup"
                  className="rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
                >
                  Try the live demo
                </Link>
                <Link
                  href="/pitch"
                  className="rounded-lg border border-slate-700 px-5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
                >
                  Read the pitch
                </Link>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Free to try. Email signup, no credit card required.
              </p>
              <div className="mt-8 flex flex-wrap gap-2 text-[11px] text-slate-400">
                {[
                  "OpenAI-compatible",
                  "Fail-closed DLP",
                  "Metadata-only audit",
                  "8 providers",
                ].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-slate-800 bg-slate-900/60 px-3 py-1"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-2xl shadow-black/40">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                Request path
              </p>
              <div className="mt-4 space-y-2 font-mono text-[11px] leading-relaxed text-slate-300 sm:text-xs">
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                  Your app · POST /v1/chat/completions
                </div>
                <div className="text-center text-slate-600">↓</div>
                <div className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-cyan-200">
                  Ladon Gateway
                  <span className="mt-1 block text-slate-300">
                    auth → loop → budget → DLP scan → route
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-slate-300">
                    Presidio
                    <span className="mt-1 block text-slate-500">
                      PII / secrets / injection
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-slate-300">
                    Project config
                    <span className="mt-1 block text-slate-500">
                      keys · providers · policy
                    </span>
                  </div>
                </div>
                <div className="text-center text-slate-600">↓</div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
                  LLM provider · Groq, OpenAI, Anthropic, Gemini, …
                </div>
                <div className="text-center text-slate-600">↓</div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-slate-400">
                  Metadata-only audit + usage → dashboard
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="border-t border-slate-800/70">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                How it works
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white">
                The gateway enforces policy at runtime. The cloud platform
                configures and reports on it.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-400">
                Ladon Cloud is not just a dashboard. The gateway is the runtime
                request path: without it, none of the DLP, budget, loop, or audit
                controls would apply. The dashboard and APIs are the hosted
                control layer around that gateway.
              </p>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-2">
              {FLOW_STEPS.map((item) => (
                <article
                  key={item.step}
                  className="rounded-xl border border-slate-800 bg-slate-900/50 p-5"
                >
                  <span className="font-mono text-xs text-cyan-400">{item.step}</span>
                  <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="border-t border-slate-800/70">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                What you get
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white">
                Security controls for real LLM traffic
              </h2>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <article
                  key={feature.title}
                  className="rounded-xl border border-slate-800 bg-slate-900/50 p-5"
                >
                  <h3 className="text-sm font-semibold text-white">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    {feature.description}
                  </p>
                </article>
              ))}
            </div>
            <div className="mt-8 rounded-xl border border-slate-800 bg-slate-900/40 p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Supported providers
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {PROVIDERS.map((provider) => (
                  <span
                    key={provider}
                    className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-300"
                  >
                    {provider}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="quickstart" className="border-t border-slate-800/70">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
                Try it in 2 minutes
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white">
                From signup to your first secured request
              </h2>
              <ol className="mt-6 space-y-4">
                {QUICKSTART_STEPS.map((item, index) => (
                  <li key={item.title} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-slate-300">
                      {index + 1}
                    </span>
                    <div>
                      <p className="text-sm font-medium text-slate-100">{item.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                        {item.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <Link
                href="/signup"
                className="mt-7 inline-block rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
              >
                Create a free account
              </Link>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                Example request
              </p>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 text-[11px] leading-relaxed text-slate-300">
                <code>{`curl -sS ${GATEWAY_URL}/v1/chat/completions \\
  -H "Authorization: Bearer gate_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -H "x-provider: groq" \\
  -d '{"model":"openai/gpt-oss-120b","messages":[{"role":"user","content":"Say hello in one sentence."}]}'`}</code>
              </pre>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Replace <code className="text-slate-400">gate_live_YOUR_KEY</code>{" "}
                with the key shown once under API keys. Provider keys never go in
                the request — store them encrypted in Providers. Add{" "}
                <code className="text-slate-400">&quot;stream&quot;: true</code>{" "}
                for streaming responses.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            Ladon Cloud — AI security gateway and hosted control plane. Built for
            the Huawei ICT Competition.
          </p>
          <nav className="flex flex-wrap items-center gap-4">
            <Link href="/pitch" className="transition hover:text-slate-300">
              Pitch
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
