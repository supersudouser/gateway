import Link from "next/link";

import { HelpTip } from "@/components/ui/help-tip";
import type { UsageSetup } from "@/lib/usage";

type ChecklistItem = {
  done: boolean;
  title: string;
  description: string;
  href: string;
  cta: string;
};

export function SetupEmptyState({
  projectId,
  setup,
}: {
  projectId: string;
  setup: UsageSetup;
}) {
  const items: ChecklistItem[] = [
    {
      done: setup.activeKeys > 0,
      title: "Create a gateway API key",
      description:
        setup.activeKeys > 0
          ? `${setup.activeKeys} active key${setup.activeKeys === 1 ? "" : "s"}.`
          : "Your applications authenticate to the gateway with this key.",
      href: `/projects/${projectId}/keys`,
      cta: setup.activeKeys > 0 ? "Manage keys" : "Create key",
    },
    {
      done: setup.activeProviders > 0,
      title: "Connect a provider",
      description:
        setup.activeProviders > 0
          ? `${setup.activeProviders} active provider credential${
              setup.activeProviders === 1 ? "" : "s"
            }.`
          : "Store an upstream API key so the gateway can route requests.",
      href: `/projects/${projectId}/providers`,
      cta: setup.activeProviders > 0 ? "Manage providers" : "Connect provider",
    },
    {
      done: setup.hasPolicy,
      title: "Review the DLP policy",
      description: setup.hasPolicy
        ? "A saved policy is active for this project."
        : "Defaults apply until you save a policy: redact at 0.4 confidence.",
      href: `/projects/${projectId}/policy`,
      cta: "Open policy",
    },
  ];

  return (
    <section className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-6">
      <div className="flex items-center gap-1.5">
        <h2 className="text-lg font-semibold text-white">No traffic yet</h2>
        <HelpTip label="How Ladon Cloud works">
          Your app sends requests to the Ladon gateway instead of a provider
          directly. The gateway scans each request for PII/secrets and prompt
          injection, then forwards it upstream and records metadata-only audit
          events for this dashboard.
        </HelpTip>
      </div>
      <p className="mt-1 max-w-2xl text-sm text-slate-400">
        Finish setup, then send a request through the gateway. This dashboard
        fills in from metadata-only audit events as soon as traffic arrives.{" "}
        <Link href="/pitch" className="text-cyan-400 hover:text-cyan-300">
          See how it works →
        </Link>
      </p>

      <ol className="mt-5 grid gap-3 md:grid-cols-3">
        {items.map((item, index) => (
          <li
            key={item.title}
            className="rounded-lg border border-slate-800 bg-slate-950/60 p-4"
          >
            <div className="flex items-center gap-2">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${
                  item.done
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {item.done ? "✓" : index + 1}
              </span>
              <h3 className="text-sm font-medium text-slate-200">{item.title}</h3>
            </div>
            <p className="mt-2 text-xs text-slate-500">{item.description}</p>
            <Link
              href={item.href}
              className="mt-3 inline-block text-xs font-medium text-cyan-300 transition hover:text-cyan-200"
            >
              {item.cta} →
            </Link>
          </li>
        ))}
      </ol>

      <p className="mt-4 text-[11px] text-slate-500">
        Audit events are recorded by the data plane. The cloud control plane does not
        store prompts, responses, or PII values.
      </p>
    </section>
  );
}
