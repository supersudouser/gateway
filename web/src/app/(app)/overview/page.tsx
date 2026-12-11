import type { Metadata } from "next";
import Link from "next/link";

import { CreateOrganizationForm } from "@/components/app/create-organization-form";
import { CreateProjectForm } from "@/components/app/create-project-form";
import { CreateTeamForm } from "@/components/app/create-team-form";
import { canManageProjects, ROLE_LABELS } from "@/lib/rbac";
import { listOrganizationsWithProjectsForUser } from "@/lib/services/organizations";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Overview" };

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-white">{value}</p>
    </div>
  );
}

export default async function OverviewPage() {
  const user = await requireUser();
  const organizations = await listOrganizationsWithProjectsForUser(user.id);

  const projectCount = organizations.reduce((total, org) => total + org.projectCount, 0);
  const manageableOrgCount = organizations.filter((org) =>
    canManageProjects(org.role),
  ).length;

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400">
          Workspace
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
          Welcome{user.name ? `, ${user.name}` : ""}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage organizations and projects for your Occludra Cloud control plane.
        </p>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Organizations" value={organizations.length} />
        <StatCard label="Projects" value={projectCount} />
        <StatCard label="Organizations you manage" value={manageableOrgCount} />
      </section>

      {organizations.length === 0 ? (
        <section className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center">
          <h2 className="text-lg font-semibold text-white">Create your first organization</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
            Organizations group your projects and teammates. You will be the owner of any
            organization you create.
          </p>
        </section>
      ) : null}

      {organizations.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            Organizations
          </h2>

          <div className="grid gap-6 lg:grid-cols-2">
            {organizations.map((org) => {
              const canManage = canManageProjects(org.role);

              return (
                <article
                  key={org.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-white">{org.name}</h3>
                      <p className="mt-1 text-xs text-slate-400">
                        Created {org.createdAt.toISOString().slice(0, 10)}
                      </p>
                    </div>
                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-xs font-medium text-cyan-300">
                      {ROLE_LABELS[org.role]}
                    </span>
                  </div>

                  <div className="mt-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Teams
                    </h4>
                    {org.teams.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-500">No teams yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {org.teams.map((team) => (
                          <li
                            key={team.id}
                            className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                          >
                            <span className="text-sm text-slate-200">{team.name}</span>
                            <span className="text-[11px] text-slate-400">
                              {team.projectCount} project{team.projectCount === 1 ? "" : "s"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Projects
                    </h4>
                    {org.projects.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-500">No projects yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {org.projects.map((project) => (
                          <li
                            key={project.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                          >
                            <span className="min-w-0">
                              <Link
                                href={`/projects/${project.id}/overview`}
                                className="block truncate text-sm text-slate-200 transition hover:text-cyan-300"
                              >
                                {project.name}
                              </Link>
                              {project.team ? (
                                <span className="block truncate text-[11px] text-slate-500">
                                  Team: {project.team.name}
                                </span>
                              ) : null}
                            </span>
                            <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 text-[11px] uppercase tracking-wide text-slate-300">
                              {project.environment}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {canManage ? (
                    <div className="mt-4 space-y-4 border-t border-slate-800 pt-4">
                      <CreateTeamForm orgId={org.id} />
                      <CreateProjectForm
                        organizations={[{ id: org.id, name: org.name }]}
                        teams={org.teams.map((team) => ({ id: team.id, name: team.name }))}
                      />
                    </div>
                  ) : (
                    <p className="mt-4 border-t border-slate-800 pt-4 text-xs text-slate-500">
                      Only owners and admins can create teams or projects in this organization.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-lg font-semibold text-white">Create an organization</h2>
        <p className="mt-1 text-sm text-slate-400">
          You become the owner and can invite teammates in a later step.
        </p>
        <div className="mt-4 max-w-md">
          <CreateOrganizationForm />
        </div>
      </section>
    </div>
  );
}
