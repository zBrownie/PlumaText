export type MarkerCategory =
  | "zero-width"
  | "bidi-control"
  | "variation-tag"
  | "special-whitespace"
  | "typographic-ai"
  | "homoglyph";

export interface MarkerFinding {
  id: string;
  category: MarkerCategory;
  codePoint: string;
  name: string;
  charPreview: string;
  count: number;
  positions: number[];
  action: "removed" | "normalized";
  replacement: string;
  description: string;
}

export interface SanitizeOptions {
  removeZeroWidth?: boolean;
  removeBidiControls?: boolean;
  removeVariationAndTags?: boolean;
  normalizeWhitespace?: boolean;
  normalizeTypography?: boolean;
  fixHomoglyphs?: boolean;
}

export interface SanitizeResult {
  originalText: string;
  cleanedText: string;
  findings: MarkerFinding[];
  totalMarkersFound: number;
  hiddenMarkersFound: number;
  typographicMarkersFound: number;
  riskLevel: "clean" | "low" | "medium" | "high";
}

interface CharRule {
  codePoint: number;
  name: string;
  category: MarkerCategory;
  action: "removed" | "normalized";
  replacement: string;
  description: string;
}

const EXACT_CHAR_RULES: CharRule[] = [
  // Zero-width & invisible characters
  {
    codePoint: 0x200b,
    name: "Zero Width Space",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Caractere invisível usado em marcas d'água e rastreamento de texto.",
  },
  {
    codePoint: 0x200c,
    name: "Zero Width Non-Joiner",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Separador invisível frequentemente inserido como assinatura oculta.",
  },
  {
    codePoint: 0x200d,
    name: "Zero Width Joiner",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Conector invisível; fora de emojis compostos indica marcação oculta.",
  },
  {
    codePoint: 0xfeff,
    name: "Zero Width No-Break Space (BOM)",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Marca de ordem de bytes / espaço invisível no meio ou início do texto.",
  },
  {
    codePoint: 0x2060,
    name: "Word Joiner",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Caractere invisível que impede quebra de linha e pode carregar bits ocultos.",
  },
  {
    codePoint: 0x00ad,
    name: "Soft Hyphen",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Hífen invisível usado para segmentação ou marcação esteganográfica.",
  },
  {
    codePoint: 0x034f,
    name: "Combining Grapheme Joiner",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Caractere combinante invisível sem efeito visual em texto comum.",
  },
  {
    codePoint: 0x180e,
    name: "Mongolian Vowel Separator",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Caractere invisível obsoleto frequentemente usado em watermarks.",
  },
  {
    codePoint: 0x061c,
    name: "Arabic Letter Mark",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Marcador invisível de formatação.",
  },
  // Invisible math operators
  {
    codePoint: 0x2061,
    name: "Function Application",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Operador matemático invisível.",
  },
  {
    codePoint: 0x2062,
    name: "Invisible Times",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Operador matemático invisível.",
  },
  {
    codePoint: 0x2063,
    name: "Invisible Separator",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Operador matemático invisível.",
  },
  {
    codePoint: 0x2064,
    name: "Invisible Plus",
    category: "zero-width",
    action: "removed",
    replacement: "",
    description: "Operador matemático invisível.",
  },
  // Bidi controls
  {
    codePoint: 0x200e,
    name: "Left-to-Right Mark",
    category: "bidi-control",
    action: "removed",
    replacement: "",
    description: "Marcador bidirecional invisível.",
  },
  {
    codePoint: 0x200f,
    name: "Right-to-Left Mark",
    category: "bidi-control",
    action: "removed",
    replacement: "",
    description: "Marcador bidirecional invisível.",
  },
  // Special / LLM signature whitespaces
  {
    codePoint: 0x202f,
    name: "Narrow No-Break Space",
    category: "special-whitespace",
    action: "normalized",
    replacement: " ",
    description: "Espaço estreito inseparável muito comum em saídas de Claude e ChatGPT.",
  },
  {
    codePoint: 0x00a0,
    name: "Non-Breaking Space",
    category: "special-whitespace",
    action: "normalized",
    replacement: " ",
    description: "Espaço inseparável frequentemente copiado de interfaces de IA.",
  },
  {
    codePoint: 0x2009,
    name: "Thin Space",
    category: "special-whitespace",
    action: "normalized",
    replacement: " ",
    description: "Espaço fino não-padrão.",
  },
  {
    codePoint: 0x200a,
    name: "Hair Space",
    category: "special-whitespace",
    action: "normalized",
    replacement: " ",
    description: "Espaço ultrafino quase imperceptível usado em espaçamento artificial.",
  },
  {
    codePoint: 0x205f,
    name: "Medium Mathematical Space",
    category: "special-whitespace",
    action: "normalized",
    replacement: " ",
    description: "Espaço matemático não-padrão.",
  },
  {
    codePoint: 0x3000,
    name: "Ideographic Space",
    category: "special-whitespace",
    action: "normalized",
    replacement: " ",
    description: "Espaço largo CJK não-padrão.",
  },
  // Typographic AI telltales
  {
    codePoint: 0x2014,
    name: "Em Dash (Travessão)",
    category: "typographic-ai",
    action: "normalized",
    replacement: "-",
    description: "Travessão longo muito característico da escrita de Claude e GPT.",
  },
  {
    codePoint: 0x2013,
    name: "En Dash (Meia-risca)",
    category: "typographic-ai",
    action: "normalized",
    replacement: "-",
    description: "Traço tipográfico frequentemente inserido por LLMs.",
  },
  {
    codePoint: 0x201c,
    name: "Left Double Quotation Mark",
    category: "typographic-ai",
    action: "normalized",
    replacement: '"',
    description: "Aspas curvas tipográficas de abertura.",
  },
  {
    codePoint: 0x201d,
    name: "Right Double Quotation Mark",
    category: "typographic-ai",
    action: "normalized",
    replacement: '"',
    description: "Aspas curvas tipográficas de fechamento.",
  },
  {
    codePoint: 0x2018,
    name: "Left Single Quotation Mark",
    category: "typographic-ai",
    action: "normalized",
    replacement: "'",
    description: "Aspas simples curvas de abertura.",
  },
  {
    codePoint: 0x2019,
    name: "Right Single Quotation Mark",
    category: "typographic-ai",
    action: "normalized",
    replacement: "'",
    description: "Aspas simples curvas / apóstrofo tipográfico.",
  },
  {
    codePoint: 0x2026,
    name: "Horizontal Ellipsis",
    category: "typographic-ai",
    action: "normalized",
    replacement: "...",
    description: "Reticências em caractere único Unicode.",
  },
];

const RULE_BY_CODEPOINT = new Map<number, CharRule>(
  EXACT_CHAR_RULES.map((rule) => [rule.codePoint, rule])
);

// Common Cyrillic/Greek homoglyphs that look identical to Latin characters
const HOMOGLYPH_MAP: Record<number, { ascii: string; name: string }> = {
  0x0410: { ascii: "A", name: "Cyrillic Capital A" },
  0x0430: { ascii: "a", name: "Cyrillic Small A" },
  0x0412: { ascii: "B", name: "Cyrillic Capital Ve" },
  0x0421: { ascii: "C", name: "Cyrillic Capital Es" },
  0x0441: { ascii: "c", name: "Cyrillic Small Es" },
  0x0415: { ascii: "E", name: "Cyrillic Capital Ie" },
  0x0435: { ascii: "e", name: "Cyrillic Small Ie" },
  0x041d: { ascii: "H", name: "Cyrillic Capital En" },
  0x0406: { ascii: "I", name: "Cyrillic Capital Byelorussian-Ukrainian I" },
  0x0456: { ascii: "i", name: "Cyrillic Small Byelorussian-Ukrainian I" },
  0x041a: { ascii: "K", name: "Cyrillic Capital Ka" },
  0x041c: { ascii: "M", name: "Cyrillic Capital Em" },
  0x041e: { ascii: "O", name: "Cyrillic Capital O" },
  0x043e: { ascii: "o", name: "Cyrillic Small O" },
  0x0420: { ascii: "P", name: "Cyrillic Capital Er" },
  0x0440: { ascii: "p", name: "Cyrillic Small Er" },
  0x0422: { ascii: "T", name: "Cyrillic Capital Te" },
  0x0425: { ascii: "X", name: "Cyrillic Capital Ha" },
  0x0445: { ascii: "x", name: "Cyrillic Small Ha" },
  0x0443: { ascii: "y", name: "Cyrillic Small U" },
  0x0391: { ascii: "A", name: "Greek Capital Alpha" },
  0x0392: { ascii: "B", name: "Greek Capital Beta" },
  0x0395: { ascii: "E", name: "Greek Capital Epsilon" },
  0x039f: { ascii: "O", name: "Greek Capital Omicron" },
  0x03bf: { ascii: "o", name: "Greek Small Omicron" },
};

function formatCodePoint(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

function isEmojiCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x2600 && cp <= 0x27bf) ||
    (cp >= 0x1f1e6 && cp <= 0x1f1ff)
  );
}

function classifyRangeRule(cp: number): CharRule | null {
  if (cp >= 0x2000 && cp <= 0x2008) {
    return {
      codePoint: cp,
      name: "Unicode Special Space",
      category: "special-whitespace",
      action: "normalized",
      replacement: " ",
      description: "Espaço Unicode não-padrão (En/Em/Quad/Figure/Punctuation space).",
    };
  }
  if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) {
    return {
      codePoint: cp,
      name: "Bidirectional Control",
      category: "bidi-control",
      action: "removed",
      replacement: "",
      description: "Controle bidirecional oculto (embedding/isolate/override).",
    };
  }
  if (
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  ) {
    return {
      codePoint: cp,
      name: "Variation Selector",
      category: "variation-tag",
      action: "removed",
      replacement: "",
      description: "Seletor de variação invisível usado em esteganografia Unicode.",
    };
  }
  if (cp >= 0xe0000 && cp <= 0xe007f) {
    return {
      codePoint: cp,
      name: "Unicode Tag Character",
      category: "variation-tag",
      action: "removed",
      replacement: "",
      description: "Caractere de tag Unicode invisível (usado em watermarks ocultas).",
    };
  }
  return null;
}

/**
 * Scans text for invisible AI watermarks, special whitespace, bidi controls,
 * homoglyphs, and typographic AI telltales, returning both the cleaned text
 * and a detailed report of every marker found.
 */
export function sanitizeText(
  text: string,
  options: SanitizeOptions = {}
): SanitizeResult {
  const opts: Required<SanitizeOptions> = {
    removeZeroWidth: options.removeZeroWidth ?? true,
    removeBidiControls: options.removeBidiControls ?? true,
    removeVariationAndTags: options.removeVariationAndTags ?? true,
    normalizeWhitespace: options.normalizeWhitespace ?? true,
    normalizeTypography: options.normalizeTypography ?? true,
    fixHomoglyphs: options.fixHomoglyphs ?? true,
  };

  const findingsMap = new Map<string, MarkerFinding>();
  const outputChars: string[] = [];

  const chars = Array.from(text);
  let utf16Index = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0)!;
    const prevCp = i > 0 ? chars[i - 1].codePointAt(0)! : 0;
    const nextCp = i + 1 < chars.length ? chars[i + 1].codePointAt(0)! : 0;

    // Preserve ZWJ / FE0F when genuinely part of an emoji sequence
    if (
      cp === 0x200d &&
      (isEmojiCodePoint(prevCp) || isEmojiCodePoint(nextCp))
    ) {
      outputChars.push(ch);
      utf16Index += ch.length;
      continue;
    }
    if (cp === 0xfe0f && isEmojiCodePoint(prevCp)) {
      outputChars.push(ch);
      utf16Index += ch.length;
      continue;
    }

    const rule = RULE_BY_CODEPOINT.get(cp) ?? classifyRangeRule(cp);

    if (rule) {
      const shouldApply =
        (rule.category === "zero-width" && opts.removeZeroWidth) ||
        (rule.category === "bidi-control" && opts.removeBidiControls) ||
        (rule.category === "variation-tag" && opts.removeVariationAndTags) ||
        (rule.category === "special-whitespace" && opts.normalizeWhitespace) ||
        (rule.category === "typographic-ai" && opts.normalizeTypography);

      if (shouldApply) {
        let replacement = rule.replacement;
        // Context-aware em-dash replacement: "word—word" -> "word, word", " — " -> " - "
        if (cp === 0x2014) {
          const prevIsSpace = prevCp === 0x20 || prevCp === 0x0a;
          const nextIsSpace = nextCp === 0x20 || nextCp === 0x0a;
          replacement = prevIsSpace || nextIsSpace ? "-" : ", ";
        }

        const key = formatCodePoint(cp);
        const existing = findingsMap.get(key);
        if (existing) {
          existing.count += 1;
          existing.positions.push(utf16Index);
        } else {
          findingsMap.set(key, {
            id: key,
            category: rule.category,
            codePoint: key,
            name: rule.name,
            charPreview:
              rule.category === "typographic-ai" ? ch : `[${key}]`,
            count: 1,
            positions: [utf16Index],
            action: rule.action,
            replacement,
            description: rule.description,
          });
        }

        outputChars.push(replacement);
        utf16Index += ch.length;
        continue;
      }
    }

    // Homoglyph detection
    if (opts.fixHomoglyphs && HOMOGLYPH_MAP[cp]) {
      const h = HOMOGLYPH_MAP[cp];
      const key = formatCodePoint(cp);
      const existing = findingsMap.get(key);
      if (existing) {
        existing.count += 1;
        existing.positions.push(utf16Index);
      } else {
        findingsMap.set(key, {
          id: key,
          category: "homoglyph",
          codePoint: key,
          name: h.name,
          charPreview: ch,
          count: 1,
          positions: [utf16Index],
          action: "normalized",
          replacement: h.ascii,
          description: `Homóglifo confundível com "${h.ascii}" (pode ser usado como marca d'água).`,
        });
      }
      outputChars.push(h.ascii);
      utf16Index += ch.length;
      continue;
    }

    outputChars.push(ch);
    utf16Index += ch.length;
  }

  let cleanedText = outputChars.join("");
  if (opts.normalizeWhitespace) {
    // Collapse accidental double spaces introduced around normalized dashes/whitespace
    cleanedText = cleanedText.replace(/ {2,}/g, (match) =>
      match.length > 2 ? match : " "
    );
  }

  const findings = Array.from(findingsMap.values()).sort(
    (a, b) => b.count - a.count
  );

  const hiddenMarkersFound = findings
    .filter((f) => f.category !== "typographic-ai")
    .reduce((sum, f) => sum + f.count, 0);

  const typographicMarkersFound = findings
    .filter((f) => f.category === "typographic-ai")
    .reduce((sum, f) => sum + f.count, 0);

  const totalMarkersFound = hiddenMarkersFound + typographicMarkersFound;

  let riskLevel: SanitizeResult["riskLevel"] = "clean";
  if (hiddenMarkersFound >= 5 || totalMarkersFound >= 15) {
    riskLevel = "high";
  } else if (hiddenMarkersFound >= 1 || totalMarkersFound >= 5) {
    riskLevel = "medium";
  } else if (totalMarkersFound >= 1) {
    riskLevel = "low";
  }

  return {
    originalText: text,
    cleanedText,
    findings,
    totalMarkersFound,
    hiddenMarkersFound,
    typographicMarkersFound,
    riskLevel,
  };
}
