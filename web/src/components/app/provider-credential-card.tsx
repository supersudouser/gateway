"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { readApiError } from "@/lib/api-client";

import { HelpTip } from "@/components/ui/help-tip";

type ProviderOption = {
  id: string;
  label: string;
  defaultModel: string;
};

type CredentialView = {
  maskedKey: string;
  status: "active" | "disabled";
  defaultModel: string | null;
};

type ProviderCredentialCardProps = {
  projectId: string;
  provider: ProviderOption;
  credential: CredentialView | null;
  canManage: boolean;
};

export function ProviderCredentialCard({
  projectId,
  provider,
  credential,
  canManage,
}: ProviderCredentialCardProps) {
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(
    credential?.defaultModel ?? provider.defaultModel,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function send(payload: Record<string, unknown>, message: string) {
    setPending(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch(`/api/projects/${projectId}/providers`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(body) ?? "Could not save the provider.");
        return;
      }

      setSuccess(message);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedKey = apiKey.trim();
    const trimmedModel = defaultModel.trim();

    await send(
      {
        provider: provider.id,
        ...(trimmedKey.length > 0 ? { apiKey: trimmedKey } : {}),
        ...(trimmedModel.length > 0 ? { defaultModel: trimmedModel } : {}),
      },
      trimmedKey.length > 0 ? "API key saved." : "Default model updated.",
    );
    setApiKey("");
  }

  async function toggleStatus() {
    if (!credential) {
      return;
    }
    const next = credential.status === "active" ? "disabled" : "active";
    await send(
      { provider: provider.id, status: next },
      next === "active" ? "Provider enabled." : "Provider disabled.",
    );
  }

  const isActive = credential?.status === "active";

  return (
    <article className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">{provider.label}</h3>
          <p className="text-xs text-slate-500">{provider.id}</p>
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
            isActive
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-slate-600/40 bg-slate-700/20 text-slate-400"
          }`}
        >
          {credential ? (isActive ? "active" : "disabled") : "not configured"}
        </span>
      </div>

      <dl className="mt-3 space-y-1 text-xs text-slate-400">
        <div className="flex justify-between gap-4">
          <dt>Stored key</dt>
          <dd className="font-mono text-slate-300">{credential?.maskedKey ?? "—"}</dd>
        </div>
      </dl>

      <form onSubmit={handleSave} className="mt-4 space-y-3">
        <div>
          <div className="mb-1 flex items-center gap-1.5">
            <label
              htmlFor={`api-key-${provider.id}`}
              className="text-xs font-medium text-slate-400"
            >
              {credential ? "Replace API key" : "API key"}
            </label>
            <HelpTip label="Provider API key">
              Use the upstream API key from this provider&apos;s console (e.g.
              Groq, OpenAI), not a Ladon gateway key. Gateway keys start with
              gate_live_ and go under API keys.
            </HelpTip>
          </div>
          <input
            id={`api-key-${provider.id}`}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            disabled={!canManage || pending}
            placeholder={credential ? "Leave blank to keep current key" : "sk-…"}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 disabled:opacity-60"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center gap-1.5">
            <label
              htmlFor={`default-model-${provider.id}`}
              className="text-xs font-medium text-slate-400"
            >
              Default model
            </label>
            <HelpTip label="Default model">
              Used for requests that omit a model. A model sent in the request
              body overrides this value. Use the provider&apos;s current model
              id (e.g. openai/gpt-oss-120b for Groq).
            </HelpTip>
          </div>
          <input
            id={`default-model-${provider.id}`}
            value={defaultModel}
            onChange={(event) => setDefaultModel(event.target.value)}
            disabled={!canManage || pending}
            maxLength={120}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 disabled:opacity-60"
          />
        </div>

        {error ? (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        ) : null}
        {success ? <p className="text-xs text-emerald-300">{success}</p> : null}

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-60"
            >
              {pending ? "Saving…" : "Save"}
            </button>
            {credential ? (
              <button
                type="button"
                onClick={() => void toggleStatus()}
                disabled={pending}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-60"
              >
                {isActive ? "Disable" : "Enable"}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Only organization owners and admins can change provider credentials.
          </p>
        )}
      </form>
    </article>
  );
}
