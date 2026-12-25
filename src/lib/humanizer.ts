import { SupportedLanguage } from "./detector";
import { sanitizeText, SanitizeOptions } from "./sanitizer";

export type HumanizeTone = "natural" | "casual" | "professional" | "academic";
export type HumanizeIntensity = "light" | "balanced" | "deep";
export type LLMProvider = "local" | "openai" | "anthropic" | "gemini" | "ollama";

export interface HumanizeConfig {
  language: SupportedLanguage;
  tone: HumanizeTone;
  intensity: HumanizeIntensity;
  provider: LLMProvider;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
  sanitizeOptions?: SanitizeOptions;
  protectedTerms?: string[];
}

const PT_FILLER_INTROS: Array<[RegExp, string]> = [
  [/\b[Vv]ale ressaltar que\s+/g, ""],
  [/\b[Éé] importante destacar que\s+/g, ""],
  [/\b[Éé] fundamental (?:destacar|ressaltar|lembrar) que\s+/g, ""],
];

const EN_FILLER_INTROS: Array<[RegExp, string]> = [
  [/\b[Ii]t is worth noting that\s+/g, ""],
  [/\b[Ii]t's important to note that\s+/g, ""],
  [/\b[Nn]eedless to say,\s*/g, ""],
];

const ES_FILLER_INTROS: Array<[RegExp, string]> = [
  [/\b[Cc]abe destacar que\s+/g, ""],
  [/\b[Ee]s importante (?:destacar|señalar) que\s+/g, ""],
  [/\b[Ee]s fundamental (?:destacar|señalar|recordar) que\s+/g, ""],
];

const PT_TONE_CONNECTORS: Record<HumanizeTone, Array<[RegExp, string]>> = {
  casual: [
    [/\b[Ee]m suma,\s*/g, "No fim das contas, "],
    [/\b[Ee]m última análise,\s*/g, "Pensando bem, "],
    [/\b[Nn]esse contexto,\s*/g, "Nessa linha, "],
    [/\b[Dd]iante desse cenário,\s*/g, "Com isso, "],
    [/\b[Nn]o cenário atual,\s*/g, "Hoje em dia, "],
    [/\b[Aa]lém disso,\s*/g, "E tem mais: "],
    [/\b[Pp]or outro lado,\s*/g, "Já por outro lado, "],
  ],
  professional: [
    [/\b[Ee]m suma,\s*/g, "Em resumo, "],
    [/\b[Ee]m última análise,\s*/g, "Na prática, "],
    [/\b[Nn]esse contexto,\s*/g, "Sobre isso, "],
    [/\b[Dd]iante desse cenário,\s*/g, "Com isso, "],
    [/\b[Nn]o cenário atual,\s*/g, "Atualmente, "],
    [/\b[Aa]lém disso,\s*/g, "Além disso, "],
    [/\b[Pp]or outro lado,\s*/g, "Por outro lado, "],
  ],
  academic: [
    [/\b[Ee]m suma,\s*/g, "Em síntese, "],
    [/\b[Ee]m última análise,\s*/g, "Por fim, "],
    [/\b[Nn]esse contexto,\s*/g, "Sob essa perspectiva, "],
    [/\b[Dd]iante desse cenário,\s*/g, "Considerando esse quadro, "],
    [/\b[Nn]o cenário atual,\s*/g, "Na conjuntura atual, "],
    [/\b[Aa]lém disso,\s*/g, "Adicionalmente, "],
    [/\b[Pp]or outro lado,\s*/g, "Em contrapartida, "],
  ],
  natural: [
    [/\b[Ee]m suma,\s*/g, "Resumindo, "],
    [/\b[Ee]m última análise,\s*/g, "No fundo, "],
    [/\b[Nn]esse contexto,\s*/g, "Nessa linha, "],
    [/\b[Dd]iante desse cenário,\s*/g, "Com isso, "],
    [/\b[Nn]o cenário atual,\s*/g, "Hoje em dia, "],
    [/\b[Aa]lém disso,\s*/g, "Fora isso, "],
    [/\b[Pp]or outro lado,\s*/g, "Já por outro lado, "],
  ],
};

const PT_TONE_CLICHES: Record<HumanizeTone, Array<[RegExp, string]>> = {
  casual: [
    [/\bdesempenha um papel (?:crucial|fundamental|vital|central)\b/gi, "faz muita diferença"],
    [/\buma ampla gama de\b/gi, "vários"],
    [/\bvasta gama de\b/gi, "muitos"],
    [/\bmergulhar profundamente\b/gi, "olhar mais de perto"],
  ],
  natural: [
    [/\bdesempenha um papel (?:crucial|fundamental|vital|central)\b/gi, "faz muita diferença"],
    [/\buma ampla gama de\b/gi, "vários"],
    [/\bvasta gama de\b/gi, "muitos"],
    [/\bmergulhar profundamente\b/gi, "olhar mais de perto"],
  ],
  professional: [
    [/\bdesempenha um papel (?:crucial|fundamental|vital|central)\b/gi, "tem papel central"],
    [/\buma ampla gama de\b/gi, "diversos"],
    [/\bvasta gama de\b/gi, "vários"],
    [/\bmergulhar profundamente\b/gi, "analisar a fundo"],
  ],
  academic: [
    [/\bdesempenha um papel (?:crucial|fundamental|vital|central)\b/gi, "exerce função relevante"],
    [/\buma ampla gama de\b/gi, "um amplo conjunto de"],
    [/\bvasta gama de\b/gi, "um amplo espectro de"],
    [/\bmergulhar profundamente\b/gi, "examinar em detalhe"],
  ],
};

const EN_TONE_CONNECTORS: Record<HumanizeTone, Array<[RegExp, string]>> = {
  casual: [
    [/\b[Ii]n conclusion,\s*/g, "All in all, "],
    [/\b[Tt]o summarize,\s*/g, "Put simply, "],
    [/\b[Mm]oreover,\s*/g, "On top of that, "],
    [/\b[Ff]urthermore,\s*/g, "Plus, "],
    [/\b[Aa]dditionally,\s*/g, "Also, "],
  ],
  professional: [
    [/\b[Ii]n conclusion,\s*/g, "In short, "],
    [/\b[Tt]o summarize,\s*/g, "In short, "],
    [/\b[Mm]oreover,\s*/g, "Also, "],
    [/\b[Ff]urthermore,\s*/g, "Also, "],
    [/\b[Aa]dditionally,\s*/g, "In addition, "],
  ],
  academic: [
    [/\b[Ii]n conclusion,\s*/g, "In summary, "],
    [/\b[Tt]o summarize,\s*/g, "In summary, "],
    [/\b[Mm]oreover,\s*/g, "In addition, "],
    [/\b[Ff]urthermore,\s*/g, "In addition, "],
    [/\b[Aa]dditionally,\s*/g, "In addition, "],
  ],
  natural: [
    [/\b[Ii]n conclusion,\s*/g, "Overall, "],
    [/\b[Tt]o summarize,\s*/g, "In short, "],
    [/\b[Mm]oreover,\s*/g, "On top of that, "],
    [/\b[Ff]urthermore,\s*/g, "Also, "],
    [/\b[Aa]dditionally,\s*/g, "Along with that, "],
  ],
};

const EN_TONE_CLICHES: Record<HumanizeTone, Array<[RegExp, string]>> = {
  casual: [
    [/\bplays a (?:crucial|pivotal|vital) role\b/gi, "matters a lot"],
    [/\bdelve into\b/gi, "dig into"],
    [/\bever-evolving landscape\b/gi, "fast-changing space"],
    [/\ba testament to\b/gi, "proof of"],
    [/\butilize\b/gi, "use"],
    [/\bleverage\b/gi, "use"],
    [/\bfoster\b/gi, "encourage"],
    [/\bseamless\b/gi, "smooth"],
  ],
  natural: [
    [/\bplays a (?:crucial|pivotal|vital) role\b/gi, "matters a lot"],
    [/\bdelve into\b/gi, "dig into"],
    [/\bever-evolving landscape\b/gi, "fast-changing space"],
    [/\ba testament to\b/gi, "proof of"],
    [/\butilize\b/gi, "use"],
    [/\bleverage\b/gi, "use"],
    [/\bfoster\b/gi, "encourage"],
    [/\bseamless\b/gi, "smooth"],
  ],
  professional: [
    [/\bplays a (?:crucial|pivotal|vital) role\b/gi, "is key"],
    [/\bdelve into\b/gi, "explore"],
    [/\bever-evolving landscape\b/gi, "changing market"],
    [/\ba testament to\b/gi, "clear proof of"],
    [/\butilize\b/gi, "use"],
    [/\bleverage\b/gi, "apply"],
    [/\bfoster\b/gi, "support"],
    [/\bseamless\b/gi, "smooth"],
  ],
  academic: [
    [/\bplays a (?:crucial|pivotal|vital) role\b/gi, "serves a central function"],
    [/\bdelve into\b/gi, "examine"],
    [/\bever-evolving landscape\b/gi, "dynamic context"],
    [/\ba testament to\b/gi, "evidence of"],
    [/\butilize\b/gi, "employ"],
    [/\bleverage\b/gi, "apply"],
    [/\bfoster\b/gi, "promote"],
    [/\bseamless\b/gi, "integrated"],
  ],
};

const ES_TONE_CONNECTORS: Record<HumanizeTone, Array<[RegExp, string]>> = {
  casual: [
    [/\b[Ee]n resumen,\s*/g, "Al final, "],
    [/\b[Ee]n conclusión,\s*/g, "En pocas palabras, "],
    [/\b[Ee]n última instancia,\s*/g, "Pensándolo bien, "],
    [/\b[Ee]n este contexto,\s*/g, "En esa línea, "],
    [/\b[Aa]nte este panorama,\s*/g, "Con esto, "],
    [/\b[Ee]n el panorama actual,\s*/g, "Hoy en día, "],
    [/\b[Aa]demás,\s*/g, "Y hay más: "],
    [/\b[Pp]or otro lado,\s*/g, "Por otra parte, "],
  ],
  professional: [
    [/\b[Ee]n resumen,\s*/g, "En síntesis, "],
    [/\b[Ee]n conclusión,\s*/g, "En resumen, "],
    [/\b[Ee]n última instancia,\s*/g, "En la práctica, "],
    [/\b[Ee]n este contexto,\s*/g, "Al respecto, "],
    [/\b[Aa]nte este panorama,\s*/g, "Con esto, "],
    [/\b[Ee]n el panorama actual,\s*/g, "Actualmente, "],
    [/\b[Aa]demás,\s*/g, "Además, "],
    [/\b[Pp]or otro lado,\s*/g, "Por otro lado, "],
  ],
  academic: [
    [/\b[Ee]n resumen,\s*/g, "En síntesis, "],
    [/\b[Ee]n conclusión,\s*/g, "En conclusión, "],
    [/\b[Ee]n última instancia,\s*/g, "Por último, "],
    [/\b[Ee]n este contexto,\s*/g, "Desde esta perspectiva, "],
    [/\b[Aa]nte este panorama,\s*/g, "Considerando este marco, "],
    [/\b[Ee]n el panorama actual,\s*/g, "En la coyuntura actual, "],
    [/\b[Aa]demás,\s*/g, "Adicionalmente, "],
    [/\b[Pp]or otro lado,\s*/g, "En contraste, "],
  ],
  natural: [
    [/\b[Ee]n resumen,\s*/g, "Resumiendo, "],
    [/\b[Ee]n conclusión,\s*/g, "Al final, "],
    [/\b[Ee]n última instancia,\s*/g, "En el fondo, "],
    [/\b[Ee]n este contexto,\s*/g, "En esa línea, "],
    [/\b[Aa]nte este panorama,\s*/g, "Con esto, "],
    [/\b[Ee]n el panorama actual,\s*/g, "Hoy en día, "],
    [/\b[Aa]demás,\s*/g, "Aparte de eso, "],
    [/\b[Pp]or otro lado,\s*/g, "Por otra parte, "],
  ],
};

const ES_TONE_CLICHES: Record<HumanizeTone, Array<[RegExp, string]>> = {
  casual: [
    [/\bdesempeña un papel (?:crucial|fundamental|vital|clave)\b/gi, "marca una gran diferencia"],
    [/\buna amplia gama de\b/gi, "varios"],
    [/\bvasta gama de\b/gi, "muchos"],
    [/\bprofundizar\b/gi, "ver más de cerca"],
  ],
  natural: [
    [/\bdesempeña un papel (?:crucial|fundamental|vital|clave)\b/gi, "marca una gran diferencia"],
    [/\buna amplia gama de\b/gi, "varios"],
    [/\bvasta gama de\b/gi, "muchos"],
    [/\bprofundizar\b/gi, "ver más de cerca"],
  ],
  professional: [
    [/\bdesempeña un papel (?:crucial|fundamental|vital|clave)\b/gi, "tiene un rol clave"],
    [/\buna amplia gama de\b/gi, "diversos"],
    [/\bvasta gama de\b/gi, "varios"],
    [/\bprofundizar\b/gi, "analizar a fondo"],
  ],
  academic: [
    [/\bdesempeña un papel (?:crucial|fundamental|vital|clave)\b/gi, "ejerce una función relevante"],
    [/\buna amplia gama de\b/gi, "un amplio conjunto de"],
    [/\bvasta gama de\b/gi, "un amplio espectro de"],
    [/\bprofundizar\b/gi, "examinar en detalle"],
  ],
};

function varySentenceLength(
  text: string,
  language: SupportedLanguage
): string {
  // Split compound semicolon clauses into crisp separate sentences
  let out = text.replace(/;\s+/g, ". ");

  // Split comma-joined transitional clauses into separate sentences
  if (language === "pt") {
    out = out.replace(/,\s+(além disso|por outro lado)\b/gi, ". $1");
  } else if (language === "es") {
    out = out.replace(/,\s+(además|por otro lado|sin embargo)\b/gi, ". $1");
  } else {
    out = out.replace(
      /,\s+(moreover|furthermore|additionally|however)\b/gi,
      ". $1"
    );
  }

  // Split very long compound sentences (> 22 words) on ", mas " / ", pero " / ", but "
  const splitToken =
    language === "pt" ? ", mas " : language === "es" ? ", pero " : ", but ";
  const replacementToken =
    language === "pt" ? ". Mas " : language === "es" ? ". Pero " : ". But ";
  out = out
    .split(/([.!?]\s+|\n+)/)
    .map((segment) => {
      if (/^[.!?]\s+$|^\n+$/.test(segment)) return segment;
      const words = segment.trim().split(/\s+/);
      if (words.length <= 22) return segment;
      const idx = segment.toLowerCase().indexOf(splitToken);
      if (idx === -1) return segment;
      const leftWords = segment.slice(0, idx).trim().split(/\s+/).length;
      const rightWords = segment
        .slice(idx + splitToken.length)
        .trim()
        .split(/\s+/).length;
      if (leftWords >= 7 && rightWords >= 7) {
        return (
          segment.slice(0, idx) +
          replacementToken +
          segment.slice(idx + splitToken.length)
        );
      }
      return segment;
    })
    .join("");

  return out;
}

function capitalizeSentenceStarts(text: string): string {
  return text.replace(/(^|[.!?]\s+|\n+)(\p{Ll})/gu, (_, prefix, letter) => {
    return `${prefix}${letter.toUpperCase()}`;
  });
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Protects user-specified glossary terms (plus inline code and URLs)
 * with deterministic placeholders and returns a `restore` function.
 */
export function protectTerms(
  text: string,
  terms: string[],
  preserveCodeAndUrls = true
): { protectedText: string; restore: (output: string) => string } {
  const cleanTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter(Boolean))
  ).sort((a, b) => b.length - a.length);

  const patterns: RegExp[] = [];
  if (preserveCodeAndUrls) {
    patterns.push(/`[^`\n]+`/g);
    patterns.push(/https?:\/\/[^\s)>\]"']+/g);
  }
  for (const term of cleanTerms) {
    patterns.push(new RegExp(escapeRegExp(term), "g"));
  }

  if (patterns.length === 0) {
    return { protectedText: text, restore: (out) => out };
  }

  const hits: Array<{ start: number; end: number; value: string }> = [];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      hits.push({ start: m.index, end: m.index + m[0].length, value: m[0] });
      if (m[0].length === 0) break;
    }
  }

  if (hits.length === 0) {
    return { protectedText: text, restore: (out) => out };
  }

  hits.sort((a, b) => a.start - b.start || b.end - a.end);

  const entries: Array<{ placeholder: string; value: string }> = [];
  let protectedText = "";
  let cursor = 0;

  for (const hit of hits) {
    if (hit.start < cursor) continue;
    const placeholder = `__PLUMA_TERM_${entries.length}__`;
    protectedText += text.slice(cursor, hit.start) + placeholder;
    entries.push({ placeholder, value: hit.value });
    cursor = hit.end;
  }
  protectedText += text.slice(cursor);

  const restore = (output: string): string => {
    let restored = output;
    for (const { placeholder, value } of entries) {
      restored = restored.split(placeholder).join(value);
    }
    return restored;
  };

  return { protectedText, restore };
}

/**
 * Replaces a flagged AI cliché phrase in one click with a natural alternative.
 */
export function replaceClichePhrase(
  text: string,
  phrase: string,
  language: SupportedLanguage
): { updatedText: string; replacedCount: number; suggestion: string } {
  const normalized = phrase.toLowerCase();
  let rules: Array<[RegExp, string]> = [];
  let suggestion = "";

  if (language === "pt") {
    if (normalized.includes("vale ressaltar")) {
      rules = [[/\b[Vv]ale ressaltar que\s+/g, ""]];
      suggestion = "(removido)";
    } else if (normalized.includes("em suma")) {
      rules = [
        [/\b[Ee]m suma,\s*/g, "No fim das contas, "],
        [/\b[Ee]m última análise,\s*/g, "Pensando bem, "],
        [/\b[Ee]m conclusão,\s*/g, "Resumindo, "],
      ];
      suggestion = "No fim das contas,";
    } else if (normalized.includes("papel")) {
      rules = [
        [
          /\bdesempenha um papel (?:crucial|fundamental|vital|central)\b/gi,
          "faz muita diferença",
        ],
      ];
      suggestion = "faz muita diferença";
    } else if (normalized.includes("nesse contexto")) {
      rules = [
        [/\b[Nn]esse contexto,\s*/g, "Nessa linha, "],
        [/\b[Dd]iante desse cenário,\s*/g, "Com isso, "],
        [/\b[Nn]o cenário atual,\s*/g, "Hoje em dia, "],
      ];
      suggestion = "Nessa linha,";
    } else if (normalized.includes("fundamental")) {
      rules = [
        [/\b[Éé] (?:fundamental|imprescindível|crucial|importante) destacar que\s+/g, ""],
        [/\b[Éé] (?:fundamental|imprescindível|crucial)\b/gi, "vale"],
      ];
      suggestion = "vale / (removido)";
    } else if (normalized.includes("ampla gama")) {
      rules = [
        [/\buma ampla gama de\b/gi, "vários"],
        [/\bvasta gama de\b/gi, "muitos"],
        [/\bdiversas nuances\b/gi, "vários detalhes"],
      ];
      suggestion = "vários";
    } else if (normalized.includes("mergulhar")) {
      rules = [
        [/\bmergulhar profundamente\b/gi, "olhar mais de perto"],
        [/\b(?:mergulhar|desvendar)\b/gi, "explorar"],
      ];
      suggestion = "explorar";
    } else if (normalized.includes("conectivos")) {
      rules = [
        [/\b[Aa]lém disso,\s*/g, "E também, "],
        [/\b[Pp]ortanto,\s*/g, "Por isso, "],
        [/\b[Nn]o entanto,\s*/g, "Mas, "],
      ];
      suggestion = "E também, / Por isso,";
    }
  } else {
    if (normalized.includes("worth noting") || normalized.includes("needless")) {
      rules = [
        [/\b[Ii]t is worth noting that\s+/g, ""],
        [/\b[Ii]t's important to note that\s+/g, ""],
        [/\b[Nn]eedless to say,\s*/g, ""],
      ];
      suggestion = "(removed)";
    } else if (normalized.includes("in conclusion")) {
      rules = [
        [/\b[Ii]n conclusion,\s*/g, "All in all, "],
        [/\b[Tt]o summarize,\s*/g, "In short, "],
      ];
      suggestion = "All in all,";
    } else if (normalized.includes("moreover")) {
      rules = [
        [/\b[Mm]oreover,\s*/g, "On top of that, "],
        [/\b[Ff]urthermore,\s*/g, "Plus, "],
        [/\b[Aa]dditionally,\s*/g, "Also, "],
      ];
      suggestion = "Plus, / Also,";
    } else if (normalized.includes("role")) {
      rules = [[/\bplays a (?:crucial|pivotal|vital) role\b/gi, "matters a lot"]];
      suggestion = "matters a lot";
    } else if (normalized.includes("delve")) {
      rules = [[/\b(?:delve|delving|delves)\b/gi, "explore"]];
      suggestion = "explore";
    } else if (normalized.includes("landscape")) {
      rules = [[/\bever-evolving landscape\b/gi, "fast-changing space"]];
      suggestion = "fast-changing space";
    } else if (normalized.includes("testament")) {
      rules = [[/\ba testament to\b/gi, "proof of"]];
      suggestion = "proof of";
    } else if (normalized.includes("utilize") || normalized.includes("leverage")) {
      rules = [
        [/\butilize\b/gi, "use"],
        [/\bleverage\b/gi, "use"],
      ];
      suggestion = "use";
    } else if (normalized.includes("foster") || normalized.includes("seamless")) {
      rules = [
        [/\bfoster\b/gi, "encourage"],
        [/\bseamless\b/gi, "smooth"],
      ];
      suggestion = "encourage / smooth";
    }
  }

  if (rules.length === 0) {
    const cleanPhrase = phrase.split("/")[0]?.trim();
    if (cleanPhrase && cleanPhrase.length >= 3) {
      rules = [[new RegExp(`\\b${escapeRegExp(cleanPhrase)}\\b\\s*`, "gi"), ""]];
      suggestion = "(removido)";
    }
  }

  let updatedText = text;
  let replacedCount = 0;

  for (const [pattern, replacement] of rules) {
    updatedText = updatedText.replace(pattern, () => {
      replacedCount += 1;
      return replacement;
    });
  }

  if (replacedCount > 0) {
    updatedText = updatedText.replace(/ {2,}/g, " ");
    updatedText = capitalizeSentenceStarts(updatedText.trim());
  }

  return { updatedText, replacedCount, suggestion };
}

/**
 * Deterministic local humanizer fallback that strips hidden markers,
 * normalizes AI typography, and adapts clichés/connectors to tone & intensity.
 */
export function humanizeLocally(
  text: string,
  language: SupportedLanguage,
  sanitizeOptions?: SanitizeOptions,
  tone: HumanizeTone = "natural",
  intensity: HumanizeIntensity = "balanced",
  protectedTerms: string[] = [],
  preserveMarkdown = false
): string {
  const sanitized = sanitizeText(text, sanitizeOptions).cleanedText;
  const { protectedText, restore } = protectTerms(
    sanitized,
    protectedTerms,
    protectedTerms.length > 0
  );
  let result = protectedText;

  const fillerRules =
    language === "pt"
      ? PT_FILLER_INTROS
      : language === "es"
        ? ES_FILLER_INTROS
        : EN_FILLER_INTROS;
  for (const [pattern, replacement] of fillerRules) {
    result = result.replace(pattern, replacement);
  }

  if (intensity === "deep") {
    result = varySentenceLength(result, language);
  }

  if (intensity !== "light") {
    const connectorRules =
      language === "pt"
        ? PT_TONE_CONNECTORS[tone]
        : language === "es"
          ? ES_TONE_CONNECTORS[tone]
          : EN_TONE_CONNECTORS[tone];
    const clicheRules =
      language === "pt"
        ? PT_TONE_CLICHES[tone]
        : language === "es"
          ? ES_TONE_CLICHES[tone]
          : EN_TONE_CLICHES[tone];

    for (const [pattern, replacement] of [...connectorRules, ...clicheRules]) {
      result = result.replace(pattern, replacement);
    }
  }

  // Strip bold-lead bullet formatting like "- **Title:** body" -> "- Title: body" unless preserveMarkdown is enabled
  if (!preserveMarkdown) {
    result = result.replace(/^(\s*[-*•]\s+)\*\*([^*]+)\*\*/gm, "$1$2");
  }

  result = result.replace(/ {2,}/g, " ");
  result = capitalizeSentenceStarts(result.trim());
  return restore(result);
}

export function buildHumanizePrompts(
  cleanText: string,
  language: SupportedLanguage,
  tone: HumanizeTone,
  intensity: HumanizeIntensity,
  protectedTerms: string[] = []
): { systemPrompt: string; userPrompt: string } {
  const langLabel =
    language === "pt"
      ? "Brazilian Portuguese (PT-BR)"
      : language === "es"
        ? "Spanish"
        : "English";

  const toneInstruction: Record<HumanizeTone, string> = {
    natural: "natural, clear, human-written prose without robotic stiffness",
    casual: "relaxed, conversational, everyday human tone",
    professional: "polished yet direct and authentic workplace tone",
    academic: "thoughtful, precise academic tone without formulaic AI transitions",
  };

  const intensityInstruction: Record<HumanizeIntensity, string> = {
    light:
      "Make light edits: keep most of the original wording, but remove AI clichés, stiff transitions, and repetitive rhythm.",
    balanced:
      "Rewrite sentences to vary length and cadence naturally while keeping all facts, arguments, and structure intact.",
    deep:
      "Substantially rephrase and restructure paragraphs for maximum human burstiness and natural flow, while preserving every factual detail.",
  };

  const cleanProtected = protectedTerms.map((t) => t.trim()).filter(Boolean);
  const rules = [
    "1. Preserve the exact meaning, facts, and language of the input.",
    "2. Vary sentence length (mix short, direct sentences with longer ones).",
    "3. NEVER use em-dashes (—) or en-dashes (–). Use commas, parentheses, or periods instead.",
    "4. NEVER use AI clichés (such as 'vale ressaltar', 'em suma', 'desempenha um papel crucial', 'nesse contexto', 'delve', 'tapestry', 'it is worth noting', 'moreover', 'furthermore', 'testament to').",
    "5. Use standard ASCII quotes and normal spaces only.",
    "6. Output ONLY the rewritten text—no preamble, no explanations, no quotes wrapping the response.",
  ];
  if (cleanProtected.length > 0) {
    rules.push(
      `7. NEVER alter, translate, or paraphrase these protected terms (keep them verbatim): ${cleanProtected.join(", ")}.`
    );
  }

  const systemPrompt = [
    `You are an expert human editor rewriting text in ${langLabel}.`,
    `Target tone: ${toneInstruction[tone]}.`,
    `Rewrite intensity: ${intensityInstruction[intensity]}`,
    "Strict rules:",
    ...rules,
  ].join("\n");

  const userPrompt = `Rewrite the following text so it reads naturally as if written by a human:\n\n${cleanText}`;

  return { systemPrompt, userPrompt };
}
