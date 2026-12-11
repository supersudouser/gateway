/**
 * Known LLM providers, mirroring `config/providers.json` in the data plane.
 * The control plane only accepts these provider ids so free-text provider
 * drift cannot enter the database.
 */
export const PROVIDER_IDS = [
  "groq",
  "openai",
  "anthropic",
  "together",
  "gemini",
  "mistral",
  "deepinfra",
  "xai",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ProviderDefinition = {
  id: ProviderId;
  label: string;
  defaultModel: string;
};

export const PROVIDERS: readonly ProviderDefinition[] = [
  { id: "groq", label: "Groq", defaultModel: "llama-3.3-70b-versatile" },
  { id: "openai", label: "OpenAI", defaultModel: "gpt-4.1-mini" },
  { id: "anthropic", label: "Anthropic", defaultModel: "claude-sonnet-4-6-20260217" },
  {
    id: "together",
    label: "Together AI",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
  },
  { id: "gemini", label: "Google Gemini", defaultModel: "gemini-2.5-flash" },
  { id: "mistral", label: "Mistral", defaultModel: "mistral-large-latest" },
  {
    id: "deepinfra",
    label: "DeepInfra",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct",
  },
  { id: "xai", label: "xAI", defaultModel: "grok-3-mini" },
] as const;

const PROVIDERS_BY_ID = new Map<ProviderId, ProviderDefinition>(
  PROVIDERS.map((provider) => [provider.id, provider]),
);

export function getProviderDefinition(id: string): ProviderDefinition | undefined {
  return PROVIDERS_BY_ID.get(id as ProviderId);
}

export function isProviderId(value: string): value is ProviderId {
  return PROVIDERS_BY_ID.has(value as ProviderId);
}
