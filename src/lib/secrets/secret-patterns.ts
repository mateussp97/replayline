export interface SecretPattern {
  label: string;
  /** Must carry the global flag. When `group` is set, only that capture is hidden. */
  pattern: RegExp;
  group?: number;
}

/** Ordered from most to least specific, so a known key gets its own label before the generic rules run. */
export const SECRET_PATTERNS: SecretPattern[] = [
  { label: "private key", pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g },
  { label: "Anthropic key", pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}/g },
  { label: "OpenAI key", pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { label: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { label: "GitLab token", pattern: /\bglpat-[A-Za-z0-9_-]{16,}/g },
  { label: "AWS key id", pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g },
  { label: "Google key", pattern: /\bAIza[A-Za-z0-9_-]{30,}/g },
  { label: "Google OAuth token", pattern: /\bya29\.[A-Za-z0-9_-]{20,}/g },
  { label: "Slack token", pattern: /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g },
  { label: "Slack webhook", pattern: /https:\/\/hooks\.slack\.com\/(?:services|workflows)\/[A-Za-z0-9/_-]+/g },
  { label: "Discord webhook", pattern: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/[A-Za-z0-9/_-]+/g },
  { label: "Stripe key", pattern: /\b(?:[srp]k_(?:live|test)_[A-Za-z0-9]{10,}|whsec_[A-Za-z0-9+/=]{16,})/g },
  { label: "Supabase token", pattern: /\b(?:sbp|sb_secret|sb_publishable)_[A-Za-z0-9_-]{16,}/g },
  { label: "npm token", pattern: /\bnpm_[A-Za-z0-9]{30,}/g },
  { label: "SendGrid key", pattern: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { label: "Hugging Face token", pattern: /\bhf_[A-Za-z0-9]{20,}/g },
  { label: "JSON web token", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g },
  { label: "password in URL", pattern: /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"'`]{0,128}:([^\s@"'`]{1,256})@/gi, group: 1 },
  { label: "authorization header", pattern: /\b(?:bearer|basic|token)\s+([A-Za-z0-9._~+/=-]{16,})/gi, group: 1 },
  {
    label: "secret value",
    pattern: /(?:pass(?:word|wd|phrase)?|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?|auth)[A-Za-z0-9_-]{0,24}\\?["']?\s*(?:=|:|=>)\s*\\?["'`]?([^\s"'`,;\\)}\]<>$({[][^\s"'`,;\\)}\]<>]{5,})/gi,
    group: 1,
  },
];

/** Object keys whose whole value is hidden, whatever it looks like. */
export const SECRET_KEY = /(?:^|[_-])(?:pass(?:word|wd|phrase)?|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?)$|(?:password|apiKey|accessKey|privateKey|clientSecret|secretKey|accessToken|refreshToken|authToken)$/i;

/** A cheap test that lets most text skip the rules above. */
export const MAY_HOLD_SECRET = /BEGIN |sk-|gh[pousr]_|github_pat_|glpat-|A(?:KIA|SIA|BIA|CCA)|AIza|ya29|xox|hooks\.slack|discord|[srp]k_|whsec_|sbp_|sb_|npm_|SG\.|hf_|eyJ|:\/\/|bearer|basic|pass|secret|token|key|credential|auth/i;
