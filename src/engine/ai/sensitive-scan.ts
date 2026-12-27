import { redactSecrets } from '@/engine/permissions/redact';

/**
 * Pure, dependency-free sensitive-content scanner shared by the
 * `sensitive_check` tool and Buddy's redacted chat excerpt builder.
 */

export const SEVERITY_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
export type Severity = keyof typeof SEVERITY_RANK;

export type ContentFinding = {
  patternId: string;
  category: string;
  severity: Severity;
  summary: string;
  start: number;
  end: number;
  masked: string;
};

/**
 * Masks a matched value so at most the very edges stay visible. The raw value
 * is never a substring of the result, so this is safe for secrets, PII and
 * payment data alike.
 */
export function maskValue(raw: string): string {
  const text = raw;

  if (!text) {
    return '';
  }

  if (text.length <= 4) {
    return '*'.repeat(text.length);
  }

  const edge = text.length >= 16 ? 2 : 1;
  const hidden = Math.max(text.length - edge * 2, 3);

  return `${text.slice(0, edge)}${'*'.repeat(Math.min(hidden, 12))}${text.slice(-edge)}`;
}

export function maskedExcerpt(raw: string): string {
  return redactSecrets(maskValue(raw));
}

type SensitiveCategory = 'secret' | 'pii' | 'payment';

type SensitivePattern = {
  id: string;
  category: SensitiveCategory;
  severity: Severity;
  summary: string;
  regex: RegExp;
  validate?: (raw: string) => boolean;
};

function luhnValid(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');

  if (digits.length < 13 || digits.length > 19) {
    return false;
  }

  let sum = 0;
  let double = false;

  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = digits.charCodeAt(index) - 48;

    if (double) {
      digit *= 2;

      if (digit > 9) {
        digit -= 9;
      }
    }

    sum += digit;
    double = !double;
  }

  return sum % 10 === 0;
}

const IBAN_COUNTRY =
  /^(?:AT|AE|AU|BE|BG|BR|CA|CH|CY|CZ|DE|DK|EE|ES|FI|FR|GB|GR|HR|HU|IE|IL|IN|IS|IT|JP|KR|LT|LU|LV|MT|MX|NL|NO|NZ|PL|PT|RO|SA|SE|SG|SI|SK|TR|UA|ZA)/;

function ibanValid(raw: string): boolean {
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  return compact.length >= 15 && compact.length <= 34 && IBAN_COUNTRY.test(compact);
}

/**
 * Fixed, reviewed detector list for outgoing text. Every match is masked before
 * it leaves the tool; the raw value is never returned.
 */
const SENSITIVE_PATTERNS: SensitivePattern[] = [
  {
    id: 'private_key_block',
    category: 'secret',
    severity: 'critical',
    summary: 'A private key header was found.',
    regex: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g,
  },
  {
    id: 'aws_access_key',
    category: 'secret',
    severity: 'critical',
    summary: 'An AWS access key id was found.',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    id: 'github_token',
    category: 'secret',
    severity: 'critical',
    summary: 'A GitHub token was found.',
    regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  },
  {
    id: 'slack_token',
    category: 'secret',
    severity: 'critical',
    summary: 'A Slack token was found.',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    id: 'google_api_key',
    category: 'secret',
    severity: 'critical',
    summary: 'A Google API key was found.',
    regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  },
  {
    id: 'provider_api_key',
    category: 'secret',
    severity: 'critical',
    summary: 'An sk-style provider API key was found.',
    regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: 'jwt',
    category: 'secret',
    severity: 'high',
    summary: 'A JSON Web Token was found.',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
  {
    id: 'bearer_token',
    category: 'secret',
    severity: 'high',
    summary: 'A bearer token was found.',
    regex: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g,
  },
  {
    id: 'secret_assignment',
    category: 'secret',
    severity: 'high',
    summary: 'A secret-like key is assigned a value.',
    regex:
      /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|token)\s*(?:[:=]|is)\s*["']?[^\s"']{6,}/gi,
  },
  {
    id: 'credit_card',
    category: 'payment',
    severity: 'critical',
    summary: 'A payment card number was found.',
    regex: /\b(?:\d[ -]?){12,18}\d\b/g,
    validate: luhnValid,
  },
  {
    id: 'iban',
    category: 'payment',
    severity: 'high',
    summary: 'A bank account number (IBAN) was found.',
    regex: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g,
    validate: ibanValid,
  },
  {
    id: 'email_address',
    category: 'pii',
    severity: 'medium',
    summary: 'An email address was found.',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    id: 'phone_international',
    category: 'pii',
    severity: 'medium',
    summary: 'A phone number was found.',
    regex: /\+\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,4}\d{2,4}\b/g,
  },
  {
    id: 'phone_us',
    category: 'pii',
    severity: 'medium',
    summary: 'A phone number was found.',
    regex: /\b\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g,
  },
  {
    id: 'ssn_us',
    category: 'pii',
    severity: 'high',
    summary: 'A US social security number was found.',
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
];

function dedupeFindings<T extends { start: number; end: number; severity: Severity }>(
  findings: T[]
): T[] {
  const sorted = [...findings].sort(
    (left, right) => left.start - right.start || right.end - left.end
  );
  const kept: T[] = [];

  for (const finding of sorted) {
    const overlap = kept.findIndex(
      (existing) => finding.start < existing.end && existing.start < finding.end
    );

    if (overlap < 0) {
      kept.push(finding);
      continue;
    }

    const existing = kept[overlap];

    if (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[existing.severity]) {
      kept[overlap] = finding;
    }
  }

  return kept.sort((left, right) => left.start - right.start);
}

export function scanSensitiveContent(text: string, maxFindings = 50): ContentFinding[] {
  const findings: ContentFinding[] = [];

  for (const pattern of SENSITIVE_PATTERNS) {
    if (findings.length >= maxFindings) {
      break;
    }

    for (const match of text.matchAll(pattern.regex)) {
      if (findings.length >= maxFindings) {
        break;
      }

      const raw = match[0];

      if (!raw || (pattern.validate && !pattern.validate(raw))) {
        continue;
      }

      const start = match.index ?? 0;
      findings.push({
        patternId: pattern.id,
        category: pattern.category,
        severity: pattern.severity,
        summary: pattern.summary,
        start,
        end: start + raw.length,
        masked: maskedExcerpt(raw),
      });
    }
  }

  return dedupeFindings(findings);
}
