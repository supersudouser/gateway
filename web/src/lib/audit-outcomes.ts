export const AUDIT_OUTCOMES = [
  "allowed",
  "redacted",
  "blocked_pii",
  "blocked_prompt_injection",
  "blocked_dlp_unavailable",
  "blocked_budget",
  "blocked_loop",
  "error",
] as const;

export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const AUDIT_OUTCOME_LABELS: Record<AuditOutcome, string> = {
  allowed: "Allowed",
  redacted: "Redacted",
  blocked_pii: "Blocked · PII",
  blocked_prompt_injection: "Blocked · Injection",
  blocked_dlp_unavailable: "Blocked · DLP unavailable",
  blocked_budget: "Blocked · Budget",
  blocked_loop: "Blocked · Loop",
  error: "Error",
};

export const AUDIT_OUTCOME_BADGE_CLASSES: Record<AuditOutcome, string> = {
  allowed: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  redacted: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  blocked_pii: "border-red-500/30 bg-red-500/10 text-red-300",
  blocked_prompt_injection: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  blocked_dlp_unavailable: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  blocked_budget: "border-violet-500/30 bg-violet-500/10 text-violet-300",
  blocked_loop: "border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300",
  error: "border-slate-500/30 bg-slate-500/10 text-slate-300",
};

const OUTCOME_SET = new Set<string>(AUDIT_OUTCOMES);

export function isAuditOutcome(value: string): value is AuditOutcome {
  return OUTCOME_SET.has(value);
}
