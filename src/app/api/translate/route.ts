import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimit,
  parseJsonBody,
  validateTextInput,
} from "@/lib/apiGuard";
import { analyzeText } from "@/lib/detector";
import { HumanizeTone, LLMProvider } from "@/lib/humanizer";
import { invokeLLM, invokeLLMStream } from "@/lib/llmClient";
import { sanitizeText, SanitizeOptions } from "@/lib/sanitizer";
import {
  buildTranslatePrompts,
  TargetTranslationLanguage,
  TRANSLATION_LANGUAGES,
} from "@/lib/translator";

interface TranslateRequestBody {
  text: string;
  targetLanguage?: TargetTranslationLanguage;
  tone?: HumanizeTone;
  provider?: LLMProvider;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
  sanitizeOptions?: SanitizeOptions;
  protectedTerms?: string[];
  stream?: boolean;
}

const VALID_CODES = new Set<string>(TRANSLATION_LANGUAGES.map((l) => l.code));

export async function POST(request: NextRequest) {
  const rateLimited = enforceRateLimit(request);
  if (rateLimited) return rateLimited;

  try {
    const parsed = await parseJsonBody<TranslateRequestBody>(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const textCheck = validateTextInput(
      body.text,
      "Não há texto no campo de resultado para traduzir."
    );
    if (!textCheck.ok) return textCheck.response;
    const rawText = textCheck.text;

    const targetLanguage: TargetTranslationLanguage =
      body.targetLanguage && VALID_CODES.has(body.targetLanguage)
        ? body.targetLanguage
        : "en";

    const provider: LLMProvider = body.provider ?? "local";
    if (provider === "local") {
      return NextResponse.json(
        {
          error:
            "A tradução requer selecionar um provedor de IA (OpenAI, Claude ou Gemini) nas configurações do Motor.",
        },
        { status: 400 }
      );
    }
    if (provider === "ollama") {
      return NextResponse.json(
        {
          error:
            "O Ollama local está disponível apenas no aplicativo desktop Pluma.",
        },
        { status: 400 }
      );
    }

    const tone: HumanizeTone = body.tone ?? "natural";
    const sanitizeOptions: SanitizeOptions = body.sanitizeOptions ?? {};
    const protectedTerms: string[] = Array.isArray(body.protectedTerms)
      ? body.protectedTerms
      : [];
    const cleanInput = sanitizeText(rawText, sanitizeOptions).cleanedText;

    const { systemPrompt, userPrompt } = buildTranslatePrompts(
      cleanInput,
      targetLanguage,
      tone,
      protectedTerms
    );

    if (body.stream === true) {
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          const sendEvent = (payload: unknown) => {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
            );
          };

          try {
            const translatedRaw = await invokeLLMStream(
              {
                provider,
                systemPrompt,
                userPrompt,
                apiKey: body.apiKey,
                model: body.model,
                ollamaUrl: body.ollamaUrl,
              },
              (delta) => sendEvent({ type: "chunk", text: delta })
            );

            if (!translatedRaw) {
              throw new Error("Resposta vazia do provedor ao traduzir.");
            }

            const afterSanitize = sanitizeText(translatedRaw, sanitizeOptions);
            const translatedText = afterSanitize.cleanedText;
            const afterAnalysis =
              targetLanguage === "pt" ||
              targetLanguage === "en" ||
              targetLanguage === "es"
                ? analyzeText(translatedText, targetLanguage)
                : null;

            sendEvent({
              type: "done",
              result: {
                translatedText,
                targetLanguage,
                afterSanitize,
                afterAnalysis,
              },
            });
          } catch (err) {
            sendEvent({
              type: "error",
              error:
                err instanceof Error
                  ? err.message
                  : "Erro ao traduzir o texto.",
            });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(readable, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const translatedRaw = await invokeLLM({
      provider,
      systemPrompt,
      userPrompt,
      apiKey: body.apiKey,
      model: body.model,
      ollamaUrl: body.ollamaUrl,
    });

    if (!translatedRaw) {
      throw new Error("Resposta vazia do provedor ao traduzir.");
    }

    const afterSanitize = sanitizeText(translatedRaw, sanitizeOptions);
    const translatedText = afterSanitize.cleanedText;
    const afterAnalysis =
      targetLanguage === "pt" ||
      targetLanguage === "en" ||
      targetLanguage === "es"
        ? analyzeText(translatedText, targetLanguage)
        : null;

    return NextResponse.json({
      translatedText,
      targetLanguage,
      afterSanitize,
      afterAnalysis,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Erro ao traduzir o texto.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
