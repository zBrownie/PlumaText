import { FlaggedPattern } from "./detector";
import { MarkerCategory, MarkerFinding, SanitizeOptions, sanitizeText } from "./sanitizer";

export interface XRaySegment {
  type: "text" | "marker" | "cliche";
  text: string;
  label?: string;
  category?: MarkerCategory;
  codePoint?: string;
  description?: string;
}

export interface WordDiffToken {
  type: "equal" | "removed" | "added";
  value: string;
}

const SHORT_MARKER_LABELS: Record<string, string> = {
  "U+200B": "ZWSP",
  "U+200C": "ZWNJ",
  "U+200D": "ZWJ",
  "U+FEFF": "BOM",
  "U+2060": "WJ",
  "U+00AD": "SHY",
  "U+202F": "NNBSP",
  "U+00A0": "NBSP",
  "U+2009": "THINSP",
  "U+200A": "HAIRSP",
  "U+200E": "LRM",
  "U+200F": "RLM",
  "U+2014": "—",
  "U+2013": "–",
  "U+2026": "…",
  "U+201C": "“",
  "U+201D": "”",
  "U+2018": "‘",
  "U+2019": "’",
};

function getMarkerBadgeLabel(char: string, finding: MarkerFinding): string {
  if (finding.category === "homoglyph") {
    return `${char}→${finding.replacement}`;
  }
  return SHORT_MARKER_LABELS[finding.codePoint] ?? finding.codePoint;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitTextByCliches(
  text: string,
  flaggedPatterns: FlaggedPattern[]
): XRaySegment[] {
  if (!text || flaggedPatterns.length === 0) {
    return text ? [{ type: "text", text }] : [];
  }

  const candidates: Array<{ regex: RegExp; pattern: FlaggedPattern }> = [];
  for (const fp of flaggedPatterns) {
    const parts = fp.phrase
      .split("/")
      .map((p) => p.trim())
      .filter((p) => p.length >= 3 && !p.includes("...") && !p.includes("conectivos"));

    for (const part of parts) {
      candidates.push({
        regex: new RegExp(`\\b${escapeRegExp(part)}\\b`, "gi"),
        pattern: fp,
      });
    }
  }

  if (candidates.length === 0) {
    return [{ type: "text", text }];
  }

  const matches: Array<{ start: number; end: number; pattern: FlaggedPattern }> = [];
  for (const { regex, pattern } of candidates) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      matches.push({ start: m.index, end: m.index + m[0].length, pattern });
      if (m[0].length === 0) break;
    }
  }

  if (matches.length === 0) {
    return [{ type: "text", text }];
  }

  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  const segments: XRaySegment[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start < cursor) continue;
    if (match.start > cursor) {
      segments.push({ type: "text", text: text.slice(cursor, match.start) });
    }
    segments.push({
      type: "cliche",
      text: text.slice(match.start, match.end),
      label: match.pattern.phrase,
      description: match.pattern.reason,
    });
    cursor = match.end;
  }

  if (cursor < text.length) {
    segments.push({ type: "text", text: text.slice(cursor) });
  }

  return segments;
}

/**
 * Tokenizes `text` into plain text, invisible/typographic/homoglyph markers,
 * and optional flagged AI clichés without losing any characters.
 */
export function buildXRaySegments(
  text: string,
  sanitizeOptions: SanitizeOptions = {},
  flaggedPatterns: FlaggedPattern[] = []
): XRaySegment[] {
  if (!text) return [];

  const { findings } = sanitizeText(text, sanitizeOptions);
  const markerHits: Array<{
    pos: number;
    length: number;
    finding: MarkerFinding;
  }> = [];

  for (const finding of findings) {
    for (const pos of finding.positions) {
      const cp = text.codePointAt(pos);
      const length = cp !== undefined ? String.fromCodePoint(cp).length : 1;
      markerHits.push({ pos, length, finding });
    }
  }

  markerHits.sort((a, b) => a.pos - b.pos);

  const rawSegments: XRaySegment[] = [];
  let cursor = 0;

  for (const hit of markerHits) {
    if (hit.pos < cursor) continue;
    if (hit.pos > cursor) {
      rawSegments.push({ type: "text", text: text.slice(cursor, hit.pos) });
    }
    const rawChar = text.slice(hit.pos, hit.pos + hit.length);
    rawSegments.push({
      type: "marker",
      text: rawChar,
      label: getMarkerBadgeLabel(rawChar, hit.finding),
      category: hit.finding.category,
      codePoint: hit.finding.codePoint,
      description: `${hit.finding.name} (${hit.finding.codePoint}): ${hit.finding.description}`,
    });
    cursor = hit.pos + hit.length;
  }

  if (cursor < text.length) {
    rawSegments.push({ type: "text", text: text.slice(cursor) });
  }

  if (flaggedPatterns.length === 0) {
    return rawSegments;
  }

  const finalSegments: XRaySegment[] = [];
  for (const seg of rawSegments) {
    if (seg.type === "text") {
      finalSegments.push(...splitTextByCliches(seg.text, flaggedPatterns));
    } else {
      finalSegments.push(seg);
    }
  }

  return finalSegments;
}

function pushCoalesced(
  out: WordDiffToken[],
  type: WordDiffToken["type"],
  value: string
) {
  if (!value) return;
  const last = out[out.length - 1];
  if (last && last.type === type) {
    last.value += value;
  } else {
    out.push({ type, value });
  }
}

/**
 * Computes a deterministic word-level diff preserving whitespace.
 */
export function computeWordDiff(
  beforeText: string,
  afterText: string
): WordDiffToken[] {
  if (!beforeText && !afterText) return [];
  if (beforeText === afterText) return [{ type: "equal", value: beforeText }];
  if (!beforeText) return [{ type: "added", value: afterText }];
  if (!afterText) return [{ type: "removed", value: beforeText }];

  const a = beforeText.match(/\S+|\s+/g) ?? [];
  const b = afterText.match(/\S+|\s+/g) ?? [];
  const n = a.length;
  const m = b.length;

  // Guard against quadratic memory on huge documents
  if (n * m > 400_000) {
    return [
      { type: "removed", value: beforeText },
      { type: "added", value: afterText },
    ];
  }

  // LCS DP table using flat Int32Array for speed
  const dp = new Int32Array((n + 1) * (m + 1));
  const cols = m + 1;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * cols + j] = 1 + dp[(i + 1) * cols + (j + 1)];
      } else {
        const down = dp[(i + 1) * cols + j];
        const right = dp[i * cols + (j + 1)];
        dp[i * cols + j] = down >= right ? down : right;
      }
    }
  }

  const result: WordDiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pushCoalesced(result, "equal", a[i]);
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      pushCoalesced(result, "removed", a[i]);
      i++;
    } else {
      pushCoalesced(result, "added", b[j]);
      j++;
    }
  }

  while (i < n) {
    pushCoalesced(result, "removed", a[i++]);
  }
  while (j < m) {
    pushCoalesced(result, "added", b[j++]);
  }

  return result;
}
