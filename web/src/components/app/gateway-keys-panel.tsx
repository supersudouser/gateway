"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { HelpTip } from "@/components/ui/help-tip";
import { readApiError } from "@/lib/api-client";

import { OneTimeSecret } from "./one-time-secret";

export type GatewayKeyView = {
  id: string;
  name: string;
  keyPrefix: string;
  maskedKey: string;
  status: "active" | "revoked";
  createdAtLabel: string;
  lastUsedAtLabel: string | null;
  creatorLabel: string;
};

type GatewayKeysPanelProps = {
  projectId: string;
  initialKeys: GatewayKeyView[];
  canManage: boolean;
};

type OneTime = { label: string; secret: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readCreatedSecret(payload: unknown): OneTime | null {
  if (!isRecord(payload) || typeof payload.rawKey !== "string") {
    return null;
  }
  const name =
    isRecord(payload.key) && typeof payload.key.name === "string"
      ? payload.key.name
      : "Gateway key";
  return { label: `Key: ${name}`, secret: payload.rawKey };
}

function statusBadge(status: GatewayKeyView["status"]) {
  return status === "active"
    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
    : "border-slate-600/40 bg-slate-700/20 text-slate-400";
}

export function GatewayKeysPanel({ projectId, initialKeys, canManage }: GatewayKeysPanelProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oneTime, setOneTime] = useState<OneTime | null>(null);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    setError(null);

    try {
      const response = await fetch(`/api/projects/${projectId}/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? "Could not create the key.");
        return;
      }

      const secret = readCreatedSecret(payload);
      setName("");
      if (secret) {
        setOneTime(secret);
      }
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  async function runKeyAction(key: GatewayKeyView, action: "rotate" | "revoke") {
    const message =
      action === "rotate"
        ? `Rotate "${key.name}"? The current key stops working immediately.`
        : `Revoke "${key.name}"? This cannot be undone.`;
    if (!window.confirm(message)) {
      return;
    }

    setPendingId(key.id);
    setError(null);

    try {
      const response = await fetch(
        `/api/projects/${projectId}/keys/${key.id}/${action}`,
        { method: "POST" },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? `Could not ${action} the key.`);
        return;
      }

      if (action === "rotate") {
        const secret = readCreatedSecret(payload);
        if (secret) {
          setOneTime(secret);
        }
      }
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {oneTime ? (
        <OneTimeSecret
          label={oneTime.label}
          secret={oneTime.secret}
          onDismiss={() => setOneTime(null)}
        />
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
        >
          {error}
        </p>
      ) : null}

      {canManage ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-white">Create a gateway key</h2>
            <HelpTip label="Gateway keys">
              Gateway keys authenticate your application to the Ladon gateway.
              They are not provider API keys — add provider keys under Providers.
              The raw key is displayed once; only a hash is stored.
            </HelpTip>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Customer apps use this key as{" "}
            <code className="text-slate-300">Authorization: Bearer gate_live_…</code>{" "}
            against the gateway API. The raw key is shown once.
          </p>
          <form onSubmit={handleCreate} className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={100}
              placeholder="Production app"
              aria-label="Key name"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            />
            <button
              type="submit"
              disabled={creating || name.trim().length === 0}
              className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creating ? "Creating…" : "Create key"}
            </button>
          </form>
        </section>
      ) : (
        <p className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-sm text-slate-400">
          Your role can view keys but not create, rotate, or revoke them.
        </p>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 px-5 py-3">
          <h2 className="text-sm font-semibold text-white">Gateway API keys</h2>
        </div>

        {initialKeys.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            No keys yet. Create one to connect an application to the gateway.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-2 font-medium">Name</th>
                  <th className="px-5 py-2 font-medium">Key</th>
                  <th className="px-5 py-2 font-medium">Status</th>
                  <th className="px-5 py-2 font-medium">Created</th>
                  <th className="px-5 py-2 font-medium">Last used</th>
                  {canManage ? <th className="px-5 py-2 text-right font-medium">Actions</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {initialKeys.map((key) => (
                  <tr key={key.id}>
                    <td className="px-5 py-3">
                      <span className="block font-medium text-slate-100">{key.name}</span>
                      <span className="block text-xs text-slate-500">{key.creatorLabel}</span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-300">{key.maskedKey}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadge(key.status)}`}
                      >
                        {key.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-400">{key.createdAtLabel}</td>
                    <td className="px-5 py-3 text-xs text-slate-400">
                      {key.lastUsedAtLabel ?? "Never"}
                    </td>
                    {canManage ? (
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          {key.status === "active" ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void runKeyAction(key, "rotate")}
                                disabled={pendingId === key.id}
                                className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-60"
                              >
                                {pendingId === key.id ? "Working…" : "Rotate"}
                              </button>
                              <button
                                type="button"
                                onClick={() => void runKeyAction(key, "revoke")}
                                disabled={pendingId === key.id}
                                className="rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-300 transition hover:bg-red-500/10 disabled:opacity-60"
                              >
                                Revoke
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
