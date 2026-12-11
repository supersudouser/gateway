"use client";

import { useState } from "react";

type OneTimeSecretProps = {
  label: string;
  secret: string;
  onDismiss: () => void;
};

/**
 * Shows a secret exactly once. The value only lives in component state and is
 * never persisted or re-fetched after the user dismisses it.
 */
export function OneTimeSecret({ label, secret, onDismiss }: OneTimeSecretProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  async function handleCopy() {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  }

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-amber-200">{label}</h3>
          <p className="mt-1 text-xs text-amber-200/80">
            Copy this key now. It cannot be shown again.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md border border-amber-400/40 px-3 py-1.5 text-xs font-medium text-amber-100 transition hover:bg-amber-400/10"
        >
          Done
        </button>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={secret}
          aria-label={label}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 rounded-lg border border-amber-400/30 bg-slate-950 px-3 py-2 font-mono text-xs text-amber-100"
        />
        <button
          type="button"
          onClick={handleCopy}
          className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
        >
          {copied ? "Copied" : "Copy key"}
        </button>
      </div>

      {copyError ? (
        <p className="mt-2 text-xs text-amber-200">
          Clipboard access was blocked — select the key above and copy it manually.
        </p>
      ) : null}
    </div>
  );
}
