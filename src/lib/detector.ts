import { sanitizeText } from "./sanitizer";

export type SupportedLanguage = "pt" | "en";

export interface FlaggedPattern {
  phrase: string;
  count: number;
  severity: "low" | "medium" | "high";
  reason: string;
}

export interface DetectionMetrics {
  wordCount: number;
  sentenceCount: number;
  avgSentenceLength: number;
  /** Higher means more human-like variation in sentence length (0-100) */
  burstinessScore: number;
  /** Moving-average type-token ratio scaled 0-100 */
  lexicalDiversityScore: number;
  /** Density of AI-typical clichés and transitions (0-100, higher = more AI) */
  clicheScore: number;
  /** Structural uniformity: em-dashes, bold lists, uniform paragraphs (0-100) */
  structuralScore: number;
  /** Hidden/invisible markers detected by sanitizer */
  hiddenMarkersCount: number;
}

export interface DetectionResult {
  aiProbability: number;
  verdict: "human" | "mixed" | "ai";
  language: SupportedLanguage;
  metrics: DetectionMetrics;
  flaggedPatterns: FlaggedPattern[];
  summary: string;
}

export function getVerdictLabel(verdict: DetectionResult["verdict"]): string {
  if (verdict === "ai") return "Provável IA";
  if (verdict === "mixed") return "Sinais mistos";
  return "Aspecto humano";
}

interface ClicheRule {
  pattern: RegExp;
  label: string;
  weight: number;
  severity: "low" | "medium" | "high";
  reason: string;
}

const PT_CLICHES: ClicheRule[] = [
  {
    pattern: /\bvale ressaltar\b/gi,
    label: "vale ressaltar",
    weight: 10,
    severity: "high",
    reason: "Transição clichê muito frequente em respostas de LLMs em português.",
  },
  {
    pattern: /\b(?:em suma|em última análise|em conclusão)\b/gi,
    label: "em suma / em última análise",
    weight: 9,
    severity: "high",
    reason: "Fórmula conclusiva típica de modelos como ChatGPT e Claude.",
  },
  {
    pattern: /\b(?:desempenha um papel (?:crucial|fundamental|vital|central))\b/gi,
    label: "desempenha um papel crucial/fundamental",
    weight: 12,
    severity: "high",
    reason: "Tradução literal de expressão clássica de IA ('plays a crucial role').",
  },
  {
    pattern: /\b(?:nesse contexto|diante desse cenário|no cenário atual)\b/gi,
    label: "nesse contexto / cenário atual",
    weight: 8,
    severity: "medium",
    reason: "Abertura de parágrafo padronizada por modelos de linguagem.",
  },
  {
    pattern: /\b(?:é fundamental|é imprescindível|é crucial|é importante destacar)\b/gi,
    label: "é fundamental / crucial destacar",
    weight: 7,
    severity: "medium",
    reason: "Ênfase retórica recorrente em textos gerados por IA.",
  },
  {
    pattern: /\b(?:além disso|por outro lado|no entanto|portanto)\b/gi,
    label: "conectivos formais em excesso",
    weight: 3,
    severity: "low",
    reason: "Uso repetitivo de conectivos formais cria cadência artificial.",
  },
  {
    pattern: /\bnão apenas\b[^.!?]{3,60}\bmas também\b/gi,
    label: "não apenas ..., mas também",
    weight: 8,
    severity: "medium",
    reason: "Estrutura paralela muito favorecida por Claude e GPT.",
  },
  {
    pattern: /\b(?:uma ampla gama de|vasta gama de|diversas nuances)\b/gi,
    label: "ampla gama de / nuances",
    weight: 9,
    severity: "high",
    reason: "Vocabulário genérico característico de sínteses por IA.",
  },
  {
    pattern: /\b(?:mergulhar|explorar profundamente|desvendar)\b/gi,
    label: "mergulhar / desvendar",
    weight: 8,
    severity: "medium",
    reason: "Metáfora comum adaptada de 'delve into'.",
  },
];

const EN_CLICHES: ClicheRule[] = [
  {
    pattern: /\b(?:delve|delving|delves)\b/gi,
    label: "delve / delving",
    weight: 14,
    severity: "high",
    reason: "One of the strongest lexical markers of LLM-generated English text.",
  },
  {
    pattern: /\b(?:tapestry|testament to|beacon of|ever-evolving landscape)\b/gi,
    label: "tapestry / testament / landscape",
    weight: 14,
    severity: "high",
    reason: "Overused metaphorical vocabulary heavily favored by ChatGPT and Claude.",
  },
  {
    pattern: /\b(?:it is worth noting|it's important to note|needless to say)\b/gi,
    label: "it is worth noting",
    weight: 10,
    severity: "high",
    reason: "Formulaic hedging transition typical of AI assistants.",
  },
  {
    pattern: /\b(?:in conclusion|to summarize|in summary|ultimately)\b/gi,
    label: "in conclusion / in summary",
    weight: 8,
    severity: "medium",
    reason: "Standardized closing formula in AI essays.",
  },
  {
    pattern: /\b(?:moreover|furthermore|additionally|consequently)\b/gi,
    label: "moreover / furthermore / additionally",
    weight: 4,
    severity: "low",
    reason: "High density of formal transitions lowers human burstiness.",
  },
  {
    pattern: /\b(?:plays a (?:crucial|pivotal|vital) role)\b/gi,
    label: "plays a crucial/pivotal role",
    weight: 11,
    severity: "high",
    reason: "Classic AI filler phrase.",
  },
  {
    pattern: /\bnot only\b[^.!?]{3,60}\bbut also\b/gi,
    label: "not only ..., but also",
    weight: 8,
    severity: "medium",
    reason: "Symmetric parallel structure overused by LLMs.",
  },
  {
    pattern: /\b(?:foster|underscore|leverage|harness|multifaceted|seamless)\b/gi,
    label: "foster / leverage / multifaceted / seamless",
    weight: 6,
    severity: "medium",
    reason: "Corporate-academic buzzwords overrepresented in AI outputs.",
  },
];

const PT_STOPWORDS = new Set([
  "que", "não", "para", "com", "uma", "como", "mais", "isso", "dos", "das",
  "por", "também", "sobre", "entre", "quando", "muito", "pode", "são", "está",
]);

const EN_STOPWORDS = new Set([
  "the", "and", "that", "with", "for", "this", "from", "are", "was", "have",
  "which", "their", "about", "would", "could", "there", "these", "into",
]);

export function detectLanguage(text: string): SupportedLanguage {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let ptHits = 0;
  let enHits = 0;
  for (const w of words) {
    if (PT_STOPWORDS.has(w)) ptHits++;
    if (EN_STOPWORDS.has(w)) enHits++;
  }
  // Portuguese diacritics are also a strong signal
  const ptDiacritics = (text.match(/[ãõçáéíóúâêôà]/gi) ?? []).length;
  ptHits += ptDiacritics * 0.5;
  return ptHits >= enHits ? "pt" : "en";
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && /\p{L}/u.test(s));
}

function calculateBurstiness(sentenceLengths: number[]): number {
  if (sentenceLengths.length < 2) return 50;
  const mean =
    sentenceLengths.reduce((a, b) => a + b, 0) / sentenceLengths.length;
  if (mean === 0) return 50;
  const variance =
    sentenceLengths.reduce((acc, len) => acc + (len - mean) ** 2, 0) /
    sentenceLengths.length;
  const cv = Math.sqrt(variance) / mean;
  // Human writing typically has CV >= 0.45; AI often sits around 0.15 - 0.30
  return Math.max(0, Math.min(100, Math.round((cv / 0.65) * 100)));
}

function calculateMATTR(words: string[], windowSize = 40): number {
  if (words.length === 0) return 50;
  if (words.length <= windowSize) {
    const unique = new Set(words).size;
    return Math.round((unique / words.length) * 100);
  }
  let sumTTR = 0;
  const windows = words.length - windowSize + 1;
  for (let i = 0; i < windows; i++) {
    const slice = words.slice(i, i + windowSize);
    sumTTR += new Set(slice).size / windowSize;
  }
  return Math.round((sumTTR / windows) * 100);
}

/**
 * Evaluates text using local stylometric heuristics, AI cliché density,
 * structural patterns, and hidden Unicode watermark detection.
 */
export function analyzeText(
  text: string,
  languageOverride?: SupportedLanguage
): DetectionResult {
  const trimmed = text.trim();
  const language = languageOverride ?? detectLanguage(trimmed);

  if (!trimmed) {
    return {
      aiProbability: 0,
      verdict: "human",
      language,
      metrics: {
        wordCount: 0,
        sentenceCount: 0,
        avgSentenceLength: 0,
        burstinessScore: 0,
        lexicalDiversityScore: 0,
        clicheScore: 0,
        structuralScore: 0,
        hiddenMarkersCount: 0,
      },
      flaggedPatterns: [],
      summary: "Insira um texto para iniciar a análise.",
    };
  }

  const sanitizeReport = sanitizeText(trimmed);
  const cleanForAnalysis = sanitizeReport.cleanedText;

  const words = (cleanForAnalysis.toLowerCase().match(/\p{L}+/gu) ?? []);
  const wordCount = words.length;
  const sentences = splitSentences(cleanForAnalysis);
  const sentenceCount = Math.max(1, sentences.length);
  const sentenceLengths = sentences.map(
    (s) => (s.match(/\p{L}+/gu) ?? []).length
  );
  const avgSentenceLength =
    sentenceLengths.length > 0
      ? Math.round(
          (sentenceLengths.reduce((a, b) => a + b, 0) /
            sentenceLengths.length) *
            10
        ) / 10
      : 0;

  const burstinessScore = calculateBurstiness(sentenceLengths);
  const lexicalDiversityScore = calculateMATTR(words);

  // Cliché matching
  const rules = language === "pt" ? PT_CLICHES : EN_CLICHES;
  const flaggedPatterns: FlaggedPattern[] = [];
  let clichePoints = 0;

  for (const rule of rules) {
    const matches = cleanForAnalysis.match(rule.pattern);
    if (matches && matches.length > 0) {
      clichePoints += matches.length * rule.weight;
      flaggedPatterns.push({
        phrase: rule.label,
        count: matches.length,
        severity: rule.severity,
        reason: rule.reason,
      });
    }
  }

  // Normalize cliché score by text length (per ~120 words)
  const lengthFactor = Math.max(1, wordCount / 120);
  const clicheScore = Math.min(100, Math.round((clichePoints / lengthFactor) * 2.2));

  // Structural telltales (em-dashes, bold-lead lists, repetitive openers)
  let structuralPoints = 0;
  const emDashCount = (trimmed.match(/\u2014|\u2013/g) ?? []).length;
  if (emDashCount > 0) {
    structuralPoints += Math.min(35, emDashCount * 10);
    flaggedPatterns.push({
      phrase: "Travessões (— / –)",
      count: emDashCount,
      severity: emDashCount >= 3 ? "high" : "medium",
      reason: "Uso frequente de travessões tipográficos é um sinal forte de escrita por IA.",
    });
  }

  const boldBulletCount = (
    trimmed.match(/^\s*[-*•]\s+\*\*[^*]+\*\*/gm) ?? []
  ).length;
  if (boldBulletCount >= 2) {
    structuralPoints += Math.min(35, boldBulletCount * 8);
    flaggedPatterns.push({
      phrase: "Listas com título em negrito",
      count: boldBulletCount,
      severity: "medium",
      reason: "Padrão de formatação típico de respostas estruturadas de LLMs.",
    });
  }

  // Repetitive sentence openers
  const openers = sentences
    .map((s) => (s.toLowerCase().match(/^\p{L}+/u) ?? [""])[0])
    .filter(Boolean);
  const openerCounts = new Map<string, number>();
  for (const op of openers) {
    openerCounts.set(op, (openerCounts.get(op) ?? 0) + 1);
  }
  const maxOpenerRepeat = Math.max(0, ...openerCounts.values());
  if (openers.length >= 4 && maxOpenerRepeat >= Math.ceil(openers.length * 0.4)) {
    structuralPoints += 20;
  }

  const structuralScore = Math.min(100, structuralPoints);

  // Combine signals into final AI probability (0-100)
  // Low burstiness => higher AI score
  const lowBurstinessRisk = Math.max(0, 100 - burstinessScore);
  // Very uniform/low or overly polished lexical diversity contributes slightly
  const lexicalRisk =
    lexicalDiversityScore < 55
      ? 65
      : lexicalDiversityScore > 82
        ? 45
        : 30;
  const hiddenMarkerBoost = Math.min(25, sanitizeReport.hiddenMarkersFound * 6);

  const rawProbability =
    clicheScore * 0.38 +
    lowBurstinessRisk * 0.27 +
    structuralScore * 0.2 +
    lexicalRisk * 0.15 +
    hiddenMarkerBoost;

  const aiProbability = Math.max(2, Math.min(99, Math.round(rawProbability)));

  let verdict: DetectionResult["verdict"] = "human";
  if (aiProbability >= 62) {
    verdict = "ai";
  } else if (aiProbability >= 36) {
    verdict = "mixed";
  }

  const summary =
    verdict === "ai"
      ? "Alta probabilidade de texto gerado por IA: padrão rítmico uniforme, clichês típicos ou marcações detectadas."
      : verdict === "mixed"
        ? "Sinais mistos: há trechos com cadência artificial ou expressões comuns de IA."
        : "Texto com características predominantemente humanas e variação natural.";

  return {
    aiProbability,
    verdict,
    language,
    metrics: {
      wordCount,
      sentenceCount,
      avgSentenceLength,
      burstinessScore,
      lexicalDiversityScore,
      clicheScore,
      structuralScore,
      hiddenMarkersCount: sanitizeReport.hiddenMarkersFound,
    },
    flaggedPatterns,
    summary,
  };
}
