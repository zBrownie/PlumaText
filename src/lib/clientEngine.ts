import { invoke } from "@tauri-apps/api/core";
import {
  analyzeText,
  detectLanguage,
  DetectionResult,
  SupportedLanguage,
} from "./detector";
import {
  buildHumanizePrompts,
  HumanizeIntensity,
  humanizeLocally,
  HumanizeTone,
  LLMProvider,
} from "./humanizer";
import { isTauriRuntime } from "./runtime";
import {
  invokeLLMStream,
  TestConnectionOptions,
  TestConnectionResult,
  testProviderConnection,
} from "./llmClient";
import { SanitizeOptions, SanitizeResult, sanitizeText } from "./sanitizer";
import { buildTranslatePrompts, TargetTranslationLanguage } from "./translator";

export interface ClientHumanizeParams {
  text: string;
  language: SupportedLanguage | "auto";
  tone: HumanizeTone;
  intensity: HumanizeIntensity;
  provider: LLMProvider;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
  sanitizeOptions: SanitizeOptions;
  protectedTerms?: string[];
  preserveMarkdown?: boolean;
  onChunk?: (chunk: string) => void;
}

export interface ClientHumanizeResult {
  humanizedText: string;
  beforeSanitize: SanitizeResult;
  afterSanitize: SanitizeResult;
  beforeAnalysis: DetectionResult;
  afterAnalysis: DetectionResult;
  providerUsed: LLMProvider;
  fallbackReason?: string;
}

export interface ClientTranslateParams {
  text: string;
  targetLanguage: TargetTranslationLanguage;
  tone: HumanizeTone;
  provider: LLMProvider;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
  sanitizeOptions: SanitizeOptions;
  protectedTerms?: string[];
  onChunk?: (chunk: string) => void;
}

export interface ClientTranslateResult {
  translatedText: string;
  targetLanguage: TargetTranslationLanguage;
  afterSanitize: SanitizeResult;
  afterAnalysis: DetectionResult | null;
}

async function callDesktopLLM(params: {
  provider: Exclude<LLMProvider, "local">;
  systemPrompt: string;
  userPrompt: string;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
}): Promise<string> {
  return invoke<string>("call_llm", {
    request: {
      provider: params.provider,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      apiKey: params.apiKey,
      model: params.model,
      ollamaUrl: params.ollamaUrl,
    },
  });
}

async function readJsonSafe<T>(res: Response, fallbackError: string): Promise<T> {
  const raw = await res.text();
  let data: unknown = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      if (!res.ok) {
        throw new Error(`${fallbackError} (HTTP ${res.status})`);
      }
      throw new Error("Resposta inválida do servidor.");
    }
  }

  if (!res.ok) {
    const errMsg =
      data &&
      typeof data === "object" &&
      "error" in data &&
      typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

async function readSSEResponse<T>(
  res: Response,
  fallbackError: string,
  onChunk: (chunk: string) => void
): Promise<T> {
  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
    return readJsonSafe<T>(res, fallbackError);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalResult: T | null = null;

  const processLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, "");
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trimStart();
    if (!payload) return;
    let parsed: { type?: string; text?: string; result?: T; error?: string };
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (parsed.type === "chunk" && typeof parsed.text === "string") {
      onChunk(parsed.text);
    } else if (parsed.type === "done" && parsed.result !== undefined) {
      finalResult = parsed.result;
    } else if (parsed.type === "error") {
      throw new Error(parsed.error || fallbackError);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        processLine(line);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split("\n")) {
        processLine(line);
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (finalResult === null) {
    throw new Error(fallbackError);
  }
  return finalResult;
}

export async function runHumanize(
  params: ClientHumanizeParams
): Promise<ClientHumanizeResult> {
  const { onChunk, ...requestBody } = params;

  if (params.provider !== "local" && !isTauriRuntime()) {
    const res = await fetch("/api/humanize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        onChunk ? { ...requestBody, stream: true } : requestBody
      ),
    });

    if (onChunk) {
      return readSSEResponse<ClientHumanizeResult>(
        res,
        "Falha ao processar o texto",
        onChunk
      );
    }

    return readJsonSafe<ClientHumanizeResult>(
      res,
      "Falha ao processar o texto"
    );
  }

  const resolvedLanguage: SupportedLanguage =
    params.language !== "auto" ? params.language : detectLanguage(params.text);

  const beforeSanitize = sanitizeText(params.text, params.sanitizeOptions);
  const beforeAnalysis = analyzeText(params.text, resolvedLanguage);

  let rewritten = "";
  let providerUsed: LLMProvider = params.provider;
  let fallbackReason: string | undefined;

  if (params.provider === "local") {
    rewritten = humanizeLocally(
      params.text,
      resolvedLanguage,
      params.sanitizeOptions,
      params.tone,
      params.intensity,
      params.protectedTerms,
      params.preserveMarkdown
    );
  } else {
    const { systemPrompt, userPrompt } = buildHumanizePrompts(
      beforeSanitize.cleanedText,
      resolvedLanguage,
      params.tone,
      params.intensity,
      params.protectedTerms
    );

    try {
      rewritten = params.onChunk
        ? await invokeLLMStream(
            {
              provider: params.provider,
              systemPrompt,
              userPrompt,
              apiKey: params.apiKey,
              model: params.model,
              ollamaUrl: params.ollamaUrl,
            },
            params.onChunk
          )
        : await callDesktopLLM({
            provider: params.provider,
            systemPrompt,
            userPrompt,
            apiKey: params.apiKey,
            model: params.model,
            ollamaUrl: params.ollamaUrl,
          });

      if (!rewritten) {
        throw new Error("Resposta vazia do provedor de IA.");
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : String(err);
      providerUsed = "local";
      fallbackReason = `${message} Usando limpeza e humanização local.`;
      rewritten = humanizeLocally(
        params.text,
        resolvedLanguage,
        params.sanitizeOptions,
        params.tone,
        params.intensity,
        params.protectedTerms,
        params.preserveMarkdown
      );
    }
  }

  const afterSanitize = sanitizeText(rewritten, params.sanitizeOptions);
  const finalOutput = afterSanitize.cleanedText;
  const afterAnalysis = analyzeText(finalOutput, resolvedLanguage);

  return {
    humanizedText: finalOutput,
    beforeSanitize,
    afterSanitize,
    beforeAnalysis,
    afterAnalysis,
    providerUsed,
    fallbackReason,
  };
}

export async function runTranslate(
  params: ClientTranslateParams
): Promise<ClientTranslateResult> {
  const { onChunk, ...requestBody } = params;

  if (!isTauriRuntime()) {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        onChunk ? { ...requestBody, stream: true } : requestBody
      ),
    });

    if (onChunk) {
      return readSSEResponse<ClientTranslateResult>(
        res,
        "Falha ao traduzir o texto",
        onChunk
      );
    }

    return readJsonSafe<ClientTranslateResult>(
      res,
      "Falha ao traduzir o texto"
    );
  }

  if (params.provider === "local") {
    throw new Error(
      "A tradução requer selecionar um provedor de IA (OpenAI, Claude, Gemini) ou Ollama local nas configurações."
    );
  }

  const cleanInput = sanitizeText(
    params.text,
    params.sanitizeOptions
  ).cleanedText;
  const { systemPrompt, userPrompt } = buildTranslatePrompts(
    cleanInput,
    params.targetLanguage,
    params.tone,
    params.protectedTerms
  );

  const translatedRaw = onChunk
    ? await invokeLLMStream(
        {
          provider: params.provider,
          systemPrompt,
          userPrompt,
          apiKey: params.apiKey,
          model: params.model,
          ollamaUrl: params.ollamaUrl,
        },
        onChunk
      )
    : await callDesktopLLM({
        provider: params.provider,
        systemPrompt,
        userPrompt,
        apiKey: params.apiKey,
        model: params.model,
        ollamaUrl: params.ollamaUrl,
      });

  if (!translatedRaw) {
    throw new Error("Resposta vazia do provedor ao traduzir.");
  }

  const afterSanitize = sanitizeText(translatedRaw, params.sanitizeOptions);
  const translatedText = afterSanitize.cleanedText;
  const afterAnalysis =
    params.targetLanguage === "pt" ||
    params.targetLanguage === "en" ||
    params.targetLanguage === "es"
      ? analyzeText(translatedText, params.targetLanguage)
      : null;

  return {
    translatedText,
    targetLanguage: params.targetLanguage,
    afterSanitize,
    afterAnalysis,
  };
}

export interface ClientHumanizeAndTranslateParams extends ClientHumanizeParams {
  targetLanguage: TargetTranslationLanguage;
}

export interface ClientHumanizeAndTranslateResult {
  humanizedText: string;
  translatedText: string;
  targetLanguage: TargetTranslationLanguage;
  beforeSanitize: SanitizeResult;
  afterSanitize: SanitizeResult;
  beforeAnalysis: DetectionResult;
  afterAnalysis: DetectionResult | null;
  providerUsed: LLMProvider;
  fallbackReason?: string;
}

export async function runHumanizeAndTranslate(
  params: ClientHumanizeAndTranslateParams
): Promise<ClientHumanizeAndTranslateResult> {
  if (params.provider === "local") {
    throw new Error(
      "A tradução requer selecionar um provedor de IA (OpenAI, Claude, Gemini) ou Ollama local nas configurações."
    );
  }

  const { onChunk, ...humanizeParams } = params;
  const humanized = await runHumanize(humanizeParams);
  const translated = await runTranslate({
    text: humanized.humanizedText,
    targetLanguage: params.targetLanguage,
    tone: params.tone,
    provider: params.provider,
    apiKey: params.apiKey,
    model: params.model,
    ollamaUrl: params.ollamaUrl,
    sanitizeOptions: params.sanitizeOptions,
    protectedTerms: params.protectedTerms,
    onChunk,
  });

  return {
    humanizedText: humanized.humanizedText,
    translatedText: translated.translatedText,
    targetLanguage: translated.targetLanguage,
    beforeSanitize: humanized.beforeSanitize,
    afterSanitize: translated.afterSanitize,
    beforeAnalysis: humanized.beforeAnalysis,
    afterAnalysis: translated.afterAnalysis,
    providerUsed: humanized.providerUsed,
    fallbackReason: humanized.fallbackReason,
  };
}

export async function runTestConnection(
  params: TestConnectionOptions
): Promise<TestConnectionResult> {
  if (!isTauriRuntime()) {
    const res = await fetch("/api/test-connection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });

    return readJsonSafe<TestConnectionResult>(
      res,
      "Falha ao testar conexão com o provedor"
    );
  }

  return testProviderConnection(params);
}
