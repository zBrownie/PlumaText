import { HumanizeTone } from "./humanizer";

export type TargetTranslationLanguage = "pt" | "en" | "es" | "fr" | "de" | "it";

export interface TranslationLanguageOption {
  code: TargetTranslationLanguage;
  label: string;
  englishName: string;
}

export const TRANSLATION_LANGUAGES: TranslationLanguageOption[] = [
  { code: "en", label: "Inglês (EN)", englishName: "English" },
  { code: "pt", label: "Português (PT-BR)", englishName: "Brazilian Portuguese" },
  { code: "es", label: "Espanhol (ES)", englishName: "Spanish" },
  { code: "fr", label: "Francês (FR)", englishName: "French" },
  { code: "de", label: "Alemão (DE)", englishName: "German" },
  { code: "it", label: "Italiano (IT)", englishName: "Italian" },
];

const LANGUAGE_NAME_BY_CODE = new Map<TargetTranslationLanguage, string>(
  TRANSLATION_LANGUAGES.map((l) => [l.code, l.englishName])
);

/**
 * Builds system and user prompts for natural, watermark-free translation.
 */
export function buildTranslatePrompts(
  cleanText: string,
  targetLanguage: TargetTranslationLanguage,
  tone: HumanizeTone,
  protectedTerms: string[] = []
): { systemPrompt: string; userPrompt: string } {
  const targetName = LANGUAGE_NAME_BY_CODE.get(targetLanguage) ?? "English";

  const toneInstruction: Record<HumanizeTone, string> = {
    natural: "natural, fluent, human-written prose",
    casual: "relaxed, conversational, everyday tone",
    professional: "clear, authentic professional tone",
    academic: "precise, natural academic tone without robotic phrasing",
  };

  const cleanProtected = protectedTerms.map((t) => t.trim()).filter(Boolean);
  const rules = [
    "1. Preserve the exact meaning, facts, and paragraph structure of the source text.",
    "2. Translate idiomatically so it reads like a native human wrote it from scratch.",
    "3. NEVER use em-dashes (—) or en-dashes (–). Use commas, parentheses, or periods instead.",
    "4. Avoid stiff AI clichés and overused formal transitions.",
    "5. Use standard ASCII quotes and normal spaces only.",
    "6. Output ONLY the translated text—no preamble, notes, or surrounding quotes.",
  ];
  if (cleanProtected.length > 0) {
    rules.push(
      `7. NEVER translate or alter these protected terms (keep them verbatim): ${cleanProtected.join(", ")}.`
    );
  }

  const systemPrompt = [
    `You are an expert native translator translating into ${targetName}.`,
    `Target tone: ${toneInstruction[tone]}.`,
    "Strict rules:",
    ...rules,
  ].join("\n");

  const userPrompt = `Translate the following text into ${targetName}:\n\n${cleanText}`;

  return { systemPrompt, userPrompt };
}
