import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProviderCredentialCard } from "@/components/app/provider-credential-card";
import { HelpTip } from "@/components/ui/help-tip";
import { PROVIDERS } from "@/lib/providers";
import { canManageProviderCredentials } from "@/lib/rbac";
import { listProviderCredentialsForUser } from "@/lib/services/provider-credentials";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Providers" };

export default async function ProjectProvidersPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const user = await requireUser();
  const context = await getProjectContextForUser(user.id, projectId);

  if (!context) {
    notFound();
  }

  const credentials = await listProviderCredentialsForUser(user.id, projectId);
  const credentialsByProvider = new Map(
    credentials.map((credential) => [credential.provider, credential]),
  );
  const canManage = canManageProviderCredentials(context.role);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <div className="flex items-start gap-2">
          <p className="text-sm text-slate-300">
            Add each provider&apos;s own upstream API key (for example a Groq key
            starting with <code className="text-slate-200">gsk_</code>). This is
            not a Ladon gateway key: gateway keys start with{" "}
            <code className="text-slate-200">gate_live_</code> and authenticate
            your app under API keys. Provider keys are encrypted at rest and only
            their masked preview is shown. Requests are routed through the gateway
            API, never directly from the browser.
          </p>
          <HelpTip label="Provider credentials">
            The gateway uses this key to call the provider on behalf of your
            project. It is decrypted server-side only when forwarding a request.
            One credential per provider per project.
          </HelpTip>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {PROVIDERS.map((provider) => {
          const credential = credentialsByProvider.get(provider.id);

          return (
            <ProviderCredentialCard
              key={provider.id}
              projectId={projectId}
              provider={{
                id: provider.id,
                label: provider.label,
                defaultModel: provider.defaultModel,
              }}
              credential={
                credential
                  ? {
                      maskedKey: credential.maskedKey,
                      status: credential.status,
                      defaultModel: credential.defaultModel,
                    }
                  : null
              }
              canManage={canManage}
            />
          );
        })}
      </div>
    </div>
  );
}
