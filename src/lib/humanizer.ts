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

function varySentenceLength(
  text: string,
  language: SupportedLanguage
): string {
  // Split compound semicolon clauses into crisp separate sentences
  let out = text.replace(/;\s+/g, ". ");

  // Split comma-joined transitional clauses into separate sentences
  if (language === "pt") {
    out = out.replace(/,\s+(além disso|por outro lado)\b/gi, ". $1");
  } else {
    out = out.replace(
      /,\s+(moreover|furthermore|additionally|however)\b/gi,
      ". $1"
    );
  }

  // Split very long compound sentences (> 22 words) on ", mas " / ", but "
  const splitToken = language === "pt" ? ", mas " : ", but ";
  const replacementToken = language === "pt" ? ". Mas " : ". But ";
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

/**
 * Deterministic local humanizer fallback that strips hidden markers,
 * normalizes AI typography, and adapts clichés/connectors to tone & intensity.
 */
export function humanizeLocally(
  text: string,
  language: SupportedLanguage,
  sanitizeOptions?: SanitizeOptions,
  tone: HumanizeTone = "natural",
  intensity: HumanizeIntensity = "balanced"
): string {
  let result = sanitizeText(text, sanitizeOptions).cleanedText;

  const fillerRules = language === "pt" ? PT_FILLER_INTROS : EN_FILLER_INTROS;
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
        : EN_TONE_CONNECTORS[tone];
    const clicheRules =
      language === "pt" ? PT_TONE_CLICHES[tone] : EN_TONE_CLICHES[tone];

    for (const [pattern, replacement] of [...connectorRules, ...clicheRules]) {
      result = result.replace(pattern, replacement);
    }
  }

  // Strip bold-lead bullet formatting like "- **Title:** body" -> "- Title: body"
  result = result.replace(/^(\s*[-*•]\s+)\*\*([^*]+)\*\*/gm, "$1$2");

  result = result.replace(/ {2,}/g, " ");
  result = capitalizeSentenceStarts(result.trim());
  return result;
}

export function buildHumanizePrompts(
  cleanText: string,
  language: SupportedLanguage,
  tone: HumanizeTone,
  intensity: HumanizeIntensity
): { systemPrompt: string; userPrompt: string } {
  const langLabel =
    language === "pt" ? "Brazilian Portuguese (PT-BR)" : "English";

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

  const systemPrompt = [
    `You are an expert human editor rewriting text in ${langLabel}.`,
    `Target tone: ${toneInstruction[tone]}.`,
    `Rewrite intensity: ${intensityInstruction[intensity]}`,
    "Strict rules:",
    "1. Preserve the exact meaning, facts, and language of the input.",
    "2. Vary sentence length (mix short, direct sentences with longer ones).",
    "3. NEVER use em-dashes (—) or en-dashes (–). Use commas, parentheses, or periods instead.",
    "4. NEVER use AI clichés (such as 'vale ressaltar', 'em suma', 'desempenha um papel crucial', 'nesse contexto', 'delve', 'tapestry', 'it is worth noting', 'moreover', 'furthermore', 'testament to').",
    "5. Use standard ASCII quotes and normal spaces only.",
    "6. Output ONLY the rewritten text—no preamble, no explanations, no quotes wrapping the response.",
  ].join("\n");

  const userPrompt = `Rewrite the following text so it reads naturally as if written by a human:\n\n${cleanText}`;

  return { systemPrompt, userPrompt };
}
