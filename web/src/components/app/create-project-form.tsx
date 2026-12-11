"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { readApiError } from "@/lib/api-client";
import type { ProjectEnvironment } from "@/lib/validators/project";

type OrganizationOption = {
  id: string;
  name: string;
};

type CreateProjectFormProps = {
  organizations: OrganizationOption[];
  teams?: OrganizationOption[];
};

export function CreateProjectForm({ organizations, teams = [] }: CreateProjectFormProps) {
  const router = useRouter();
  const [orgId, setOrgId] = useState(organizations[0]?.id ?? "");
  const [teamId, setTeamId] = useState("");
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<ProjectEnvironment>("dev");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!orgId) {
      setError("Choose an organization first.");
      return;
    }

    setPending(true);
    setError(null);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          name,
          environment,
          ...(teamId ? { teamId } : {}),
        }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? "Could not create the project.");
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
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
        New project
      </p>

      {organizations.length > 1 ? (
        <div>
          <label htmlFor="project-org" className="mb-1.5 block text-sm font-medium text-slate-300">
            Organization
          </label>
          <select
            id="project-org"
            value={orgId}
            onChange={(event) => setOrgId(event.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
          >
            {organizations.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {teams.length > 0 ? (
        <div>
          <label
            htmlFor={`project-team-${organizations[0]?.id ?? "new"}`}
            className="mb-1.5 block text-sm font-medium text-slate-300"
          >
            Team <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <select
            id={`project-team-${organizations[0]?.id ?? "new"}`}
            value={teamId}
            onChange={(event) => setTeamId(event.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
          >
            <option value="">No team</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <label
            htmlFor={`project-name-${organizations[0]?.id ?? "new"}`}
            className="mb-1.5 block text-sm font-medium text-slate-300"
          >
            Project name
          </label>
          <input
            id={`project-name-${organizations[0]?.id ?? "new"}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
            placeholder="Support chatbot"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
          />
        </div>

        <div className="sm:w-32">
          <label
            htmlFor={`project-env-${organizations[0]?.id ?? "new"}`}
            className="mb-1.5 block text-sm font-medium text-slate-300"
          >
            Environment
          </label>
          <select
            id={`project-env-${organizations[0]?.id ?? "new"}`}
            value={environment}
            onChange={(event) => setEnvironment(event.target.value as ProjectEnvironment)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
          >
            <option value="dev">dev</option>
            <option value="staging">staging</option>
            <option value="prod">prod</option>
          </select>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
        >
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending || name.trim().length === 0}
        className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-sm font-semibold text-cyan-300 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}
