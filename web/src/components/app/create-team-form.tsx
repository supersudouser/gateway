"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { readApiError } from "@/lib/api-client";

type CreateTeamFormProps = {
  orgId: string;
};

export function CreateTeamForm({ orgId }: CreateTeamFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, name }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? "Could not create the team.");
        return;
      }

      setName("");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <label htmlFor={`team-name-${orgId}`} className="block text-sm font-medium text-slate-300">
        New team
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id={`team-name-${orgId}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={100}
          placeholder="Security engineering"
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
        />
        <button
          type="submit"
          disabled={pending || name.trim().length === 0}
          className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Creating…" : "Create team"}
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}
