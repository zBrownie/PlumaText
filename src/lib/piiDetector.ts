export type PIIType = "email" | "cpf" | "phone" | "token";

export interface PIIMatch {
  type: PIIType;
  label: string;
  value: string;
  placeholder: string;
}

interface RawMatch {
  type: PIIType;
  label: string;
  start: number;
  end: number;
  value: string;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const CPF_FORMATTED_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const CPF_CONTEXT_RE = /\bcpf[\s:=-]*(\d{11})\b/gi;
const PHONE_RE =
  /(?:\+?\d{1,3}[\s-]?)?(?:\(\d{2,3}\)\s?|\b\d{2}\s?)(?:9\s?)?\d{4,5}[-\s]\d{4}\b/g;
const TOKEN_RE =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;

const PLACEHOLDER_PREFIX: Record<PIIType, string> = {
  email: "EMAIL",
  cpf: "CPF",
  phone: "TELEFONE",
  token: "TOKEN",
};

function collectMatches(text: string): RawMatch[] {
  if (!text) return [];
  const raw: RawMatch[] = [];

  const addMatches = (
    re: RegExp,
    type: PIIType,
    label: string,
    groupIndex = 0
  ) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const val = m[groupIndex];
      if (!val) continue;
      const start =
        groupIndex === 0 ? m.index : m.index + m[0].lastIndexOf(val);
      raw.push({
        type,
        label,
        start,
        end: start + val.length,
        value: val,
      });
      if (m[0].length === 0) break;
    }
  };

  // Order by specificity: tokens, emails, CPFs, then phones
  addMatches(TOKEN_RE, "token", "Chave/Token");
  addMatches(EMAIL_RE, "email", "E-mail");
  addMatches(CPF_FORMATTED_RE, "cpf", "CPF");
  addMatches(CPF_CONTEXT_RE, "cpf", "CPF", 1);
  addMatches(PHONE_RE, "phone", "Telefone");

  // Sort by start index, then prefer longer/earlier match and drop overlaps
  raw.sort((a, b) => a.start - b.start || b.end - a.end);

  const nonOverlapping: RawMatch[] = [];
  let lastEnd = -1;
  for (const item of raw) {
    if (item.start < lastEnd) continue;
    nonOverlapping.push(item);
    lastEnd = item.end;
  }

  return nonOverlapping;
}

/**
 * Scans text for common PII (emails, Brazilian CPFs, phone numbers, and API tokens).
 */
export function detectPII(text: string): PIIMatch[] {
  const matches = collectMatches(text);
  const counters: Record<PIIType, number> = {
    email: 0,
    cpf: 0,
    phone: 0,
    token: 0,
  };

  return matches.map((m) => {
    counters[m.type] += 1;
    return {
      type: m.type,
      label: m.label,
      value: m.value,
      placeholder: `[${PLACEHOLDER_PREFIX[m.type]}_${counters[m.type]}]`,
    };
  });
}

/**
 * Masks detected PII with numbered placeholders like `[EMAIL_1]`, `[CPF_1]`, etc.
 */
export function maskPII(text: string): {
  maskedText: string;
  replacements: PIIMatch[];
} {
  const matches = collectMatches(text);
  if (matches.length === 0) {
    return { maskedText: text, replacements: [] };
  }

  const counters: Record<PIIType, number> = {
    email: 0,
    cpf: 0,
    phone: 0,
    token: 0,
  };

  const replacements: PIIMatch[] = [];
  let out = "";
  let cursor = 0;

  for (const m of matches) {
    counters[m.type] += 1;
    const placeholder = `[${PLACEHOLDER_PREFIX[m.type]}_${counters[m.type]}]`;
    out += text.slice(cursor, m.start) + placeholder;
    cursor = m.end;
    replacements.push({
      type: m.type,
      label: m.label,
      value: m.value,
      placeholder,
    });
  }

  out += text.slice(cursor);
  return { maskedText: out, replacements };
}
