/**
 * DLP entities supported by the Presidio data plane. Keep this list in sync
 * with `config/gateway.yaml` (dlp.entities) and the Presidio recognizers.
 */
export const PROMPT_INJECTION_ENTITY = "PROMPT_INJECTION";

export const DLP_ENTITY_IDS = [
  "EMAIL_ADDRESS",
  "PHONE_NUMBER",
  "CREDIT_CARD",
  "US_SSN",
  "PERSON",
  "LOCATION",
  "IP_ADDRESS",
  "API_KEY",
  "AWS_ACCESS_KEY",
  "PRIVATE_KEY",
  "GITHUB_TOKEN",
  "SLACK_WEBHOOK",
  "PROMPT_INJECTION",
] as const;

export type DlpEntity = (typeof DLP_ENTITY_IDS)[number];

export type DlpEntityGroup = {
  id: "pii" | "secrets" | "threat";
  label: string;
  description: string;
  entities: readonly DlpEntity[];
};

export const DLP_ENTITY_GROUPS: readonly DlpEntityGroup[] = [
  {
    id: "pii",
    label: "Personal data",
    description: "Detected by Presidio PII recognizers.",
    entities: [
      "EMAIL_ADDRESS",
      "PHONE_NUMBER",
      "CREDIT_CARD",
      "US_SSN",
      "PERSON",
      "LOCATION",
      "IP_ADDRESS",
    ],
  },
  {
    id: "secrets",
    label: "Secrets",
    description: "Credentials and tokens that should never reach a provider.",
    entities: [
      "API_KEY",
      "AWS_ACCESS_KEY",
      "PRIVATE_KEY",
      "GITHUB_TOKEN",
      "SLACK_WEBHOOK",
    ],
  },
  {
    id: "threat",
    label: "Threat detection",
    description: "Prompt injection is always enforced and cannot be disabled.",
    entities: ["PROMPT_INJECTION"],
  },
] as const;

const ALLOWED_ENTITIES = new Set<string>(DLP_ENTITY_IDS);

export const DEFAULT_DLP_ENTITIES: readonly DlpEntity[] = DLP_ENTITY_IDS;

/**
 * Canonicalise a stored/submitted entity list: drop unknown ids, de-duplicate,
 * force PROMPT_INJECTION on, and return entities in the canonical order.
 */
export function normalizeDlpEntities(entities: readonly string[]): DlpEntity[] {
  const selected = new Set<string>(entities.filter((entity) => ALLOWED_ENTITIES.has(entity)));
  selected.add(PROMPT_INJECTION_ENTITY);

  return DLP_ENTITY_IDS.filter((entity) => selected.has(entity));
}
