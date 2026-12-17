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

const PT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b[Vv]ale ressaltar que\s+/g, ""],
  [/\b[Éé] importante destacar que\s+/g, ""],
  [/\b[Éé] fundamental (?:destacar|ressaltar|lembrar) que\s+/g, ""],
  [/\b[Ee]m suma,\s*/g, "No fim das contas, "],
  [/\b[Ee]m última análise,\s*/g, "Pensando bem, "],
  [/\b[Nn]esse contexto,\s*/g, "Nessa linha, "],
  [/\b[Dd]iante desse cenário,\s*/g, "Com isso, "],
  [/\b[Nn]o cenário atual,\s*/g, "Hoje em dia, "],
  [/\b[Aa]lém disso,\s*/g, "E tem mais: "],
  [/\b[Pp]or outro lado,\s*/g, "Já por outro lado, "],
  [/\bdesempenha um papel (?:crucial|fundamental|vital|central)\b/gi, "faz muita diferença"],
  [/\buma ampla gama de\b/gi, "vários"],
  [/\bvasta gama de\b/gi, "muitos"],
  [/\bmergulhar profundamente\b/gi, "olhar mais de perto"],
];

const EN_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b[Ii]t is worth noting that\s+/g, ""],
  [/\b[Ii]t's important to note that\s+/g, ""],
  [/\b[Nn]eedless to say,\s*/g, ""],
  [/\b[Ii]n conclusion,\s*/g, "All in all, "],
  [/\b[Tt]o summarize,\s*/g, "Put simply, "],
  [/\b[Mm]oreover,\s*/g, "On top of that, "],
  [/\b[Ff]urthermore,\s*/g, "Plus, "],
  [/\b[Aa]dditionally,\s*/g, "Also, "],
  [/\bplays a (?:crucial|pivotal|vital) role\b/gi, "matters a lot"],
  [/\bdelve into\b/gi, "dig into"],
  [/\bever-evolving landscape\b/gi, "fast-changing space"],
  [/\ba testament to\b/gi, "proof of"],
  [/\butilize\b/gi, "use"],
  [/\bleverage\b/gi, "use"],
  [/\bfoster\b/gi, "encourage"],
  [/\bseamless\b/gi, "smooth"],
];

function capitalizeSentenceStarts(text: string): string {
  return text.replace(/(^|[.!?]\s+|\n+)(\p{Ll})/gu, (_, prefix, letter) => {
    return `${prefix}${letter.toUpperCase()}`;
  });
}

/**
 * Deterministic local humanizer fallback that strips hidden markers,
 * normalizes AI typography, and replaces common LLM clichés.
 */
export function humanizeLocally(
  text: string,
  language: SupportedLanguage,
  sanitizeOptions?: SanitizeOptions
): string {
  let result = sanitizeText(text, sanitizeOptions).cleanedText;
  const rules = language === "pt" ? PT_REPLACEMENTS : EN_REPLACEMENTS;

  for (const [pattern, replacement] of rules) {
    result = result.replace(pattern, replacement);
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
