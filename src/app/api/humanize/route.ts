import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimit,
  parseJsonBody,
  validateTextInput,
} from "@/lib/apiGuard";
import { analyzeText, detectLanguage, SupportedLanguage } from "@/lib/detector";
import {
  buildHumanizePrompts,
  HumanizeIntensity,
  humanizeLocally,
  HumanizeTone,
  LLMProvider,
} from "@/lib/humanizer";
import { invokeLLM, invokeLLMStream } from "@/lib/llmClient";
import { sanitizeText, SanitizeOptions } from "@/lib/sanitizer";

interface HumanizeRequestBody {
  text: string;
  language?: SupportedLanguage | "auto";
  tone?: HumanizeTone;
  intensity?: HumanizeIntensity;
  provider?: LLMProvider;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
  sanitizeOptions?: SanitizeOptions;
  protectedTerms?: string[];
  preserveMarkdown?: boolean;
  stream?: boolean;
}

export async function POST(request: NextRequest) {
  const rateLimited = enforceRateLimit(request);
  if (rateLimited) return rateLimited;

  try {
    const parsed = await parseJsonBody<HumanizeRequestBody>(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const textCheck = validateTextInput(
      body.text,
      "O texto de entrada não pode estar vazio."
    );
    if (!textCheck.ok) return textCheck.response;
    const rawText = textCheck.text;

    const resolvedLanguage: SupportedLanguage =
      body.language && body.language !== "auto"
        ? body.language
        : detectLanguage(rawText);

    const tone: HumanizeTone = body.tone ?? "natural";
    const intensity: HumanizeIntensity = body.intensity ?? "balanced";
    const requestedProvider: LLMProvider = body.provider ?? "local";
    const sanitizeOptions: SanitizeOptions = body.sanitizeOptions ?? {};
    const protectedTerms: string[] = Array.isArray(body.protectedTerms)
      ? body.protectedTerms
      : [];
    const preserveMarkdown = Boolean(body.preserveMarkdown);

    if (requestedProvider === "ollama") {
      return NextResponse.json(
        {
          error:
            "O Ollama local está disponível apenas no aplicativo desktop Pluma.",
        },
        { status: 400 }
      );
    }

    // 1. Scan & sanitize input
    const beforeSanitize = sanitizeText(rawText, sanitizeOptions);
    const beforeAnalysis = analyzeText(rawText, resolvedLanguage);

    // 2. Rewrite via selected provider (or local fallback)
    let rewritten = "";
    let providerUsed: LLMProvider = requestedProvider;
    let fallbackReason: string | undefined;

    const { systemPrompt, userPrompt } = buildHumanizePrompts(
      beforeSanitize.cleanedText,
      resolvedLanguage,
      tone,
      intensity,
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

          let streamedText = "";
          let streamProviderUsed: LLMProvider = requestedProvider;
          let streamFallbackReason: string | undefined;

          try {
            if (requestedProvider === "local") {
              streamedText = humanizeLocally(
                rawText,
                resolvedLanguage,
                sanitizeOptions,
                tone,
                intensity,
                protectedTerms,
                preserveMarkdown
              );
              sendEvent({ type: "chunk", text: streamedText });
            } else {
              try {
                streamedText = await invokeLLMStream(
                  {
                    provider: requestedProvider,
                    systemPrompt,
                    userPrompt,
                    apiKey: body.apiKey,
                    model: body.model,
                    ollamaUrl: body.ollamaUrl,
                  },
                  (delta) => sendEvent({ type: "chunk", text: delta })
                );

                if (!streamedText) {
                  throw new Error("Resposta vazia do provedor de IA.");
                }
              } catch (err) {
                const message =
                  err instanceof Error
                    ? err.message
                    : "Erro ao chamar provedor LLM.";
                streamProviderUsed = "local";
                streamFallbackReason = `${message} Usando limpeza e humanização local.`;
                streamedText = humanizeLocally(
                  rawText,
                  resolvedLanguage,
                  sanitizeOptions,
                  tone,
                  intensity,
                  protectedTerms,
                  preserveMarkdown
                );
                sendEvent({ type: "chunk", text: streamedText });
              }
            }

            const afterSanitize = sanitizeText(streamedText, sanitizeOptions);
            const finalOutput = afterSanitize.cleanedText;
            const afterAnalysis = analyzeText(finalOutput, resolvedLanguage);

            sendEvent({
              type: "done",
              result: {
                humanizedText: finalOutput,
                beforeSanitize,
                afterSanitize,
                beforeAnalysis,
                afterAnalysis,
                providerUsed: streamProviderUsed,
                fallbackReason: streamFallbackReason,
              },
            });
          } catch (err) {
            sendEvent({
              type: "error",
              error:
                err instanceof Error
                  ? err.message
                  : "Erro interno no servidor.",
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

    if (requestedProvider === "local") {
      rewritten = humanizeLocally(
        rawText,
        resolvedLanguage,
        sanitizeOptions,
        tone,
        intensity,
        protectedTerms,
        preserveMarkdown
      );
    } else {
      try {
        rewritten = await invokeLLM({
          provider: requestedProvider,
          systemPrompt,
          userPrompt,
          apiKey: body.apiKey,
          model: body.model,
          ollamaUrl: body.ollamaUrl,
        });

        if (!rewritten) {
          throw new Error("Resposta vazia do provedor de IA.");
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Erro ao chamar provedor LLM.";
        providerUsed = "local";
        fallbackReason = `${message} Usando limpeza e humanização local.`;
        rewritten = humanizeLocally(
          rawText,
          resolvedLanguage,
          sanitizeOptions,
          tone,
          intensity,
          protectedTerms,
          preserveMarkdown
        );
      }
    }

    // 3. Post-humanization sanitization & re-evaluation
    const afterSanitize = sanitizeText(rewritten, sanitizeOptions);
    const finalOutput = afterSanitize.cleanedText;
    const afterAnalysis = analyzeText(finalOutput, resolvedLanguage);

    return NextResponse.json({
      humanizedText: finalOutput,
      beforeSanitize,
      afterSanitize,
      beforeAnalysis,
      afterAnalysis,
      providerUsed,
      fallbackReason,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
