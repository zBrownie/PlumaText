import { LLMProvider } from "./humanizer";

const LLM_TIMEOUT_MS = 30_000;
const OLLAMA_TIMEOUT_MS = 45_000;

const DEFAULT_ALLOWED_OLLAMA_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
]);

export interface LLMCallOptions {
  provider: Exclude<LLMProvider, "local">;
  systemPrompt: string;
  userPrompt: string;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
}

/**
 * Validates and normalizes an Ollama base URL to prevent SSRF.
 * Only localhost/loopback hosts are permitted unless explicitly listed in
 * `ALLOWED_OLLAMA_HOSTS` (comma-separated hostnames).
 */
export function validateOllamaUrl(rawUrl?: string): string {
  const candidate = (rawUrl || "http://localhost:11434").trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("URL do Ollama inválida.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("A URL do Ollama deve usar http:// ou https://.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("A URL do Ollama não pode conter credenciais.");
  }

  const extraHosts = (process.env.ALLOWED_OLLAMA_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  const hostname = parsed.hostname.toLowerCase();
  const isAllowed =
    DEFAULT_ALLOWED_OLLAMA_HOSTS.has(hostname) || extraHosts.includes(hostname);

  if (!isAllowed) {
    throw new Error(
      "Host do Ollama não permitido. Apenas localhost/127.0.0.1 são aceitos por padrão."
    );
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  providerLabel: string
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw new Error(
        `Tempo limite excedido ao aguardar resposta de ${providerLabel}.`
      );
    }
    throw err;
  }
}

async function callOpenAI(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string
): Promise<string> {
  const res = await fetchWithTimeout(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || "gpt-4o-mini",
        temperature: 0.85,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    },
    LLM_TIMEOUT_MS,
    "OpenAI"
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

async function callAnthropic(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string
): Promise<string> {
  const res = await fetchWithTimeout(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: model || "claude-3-5-haiku-latest",
        max_tokens: 4096,
        temperature: 0.85,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    },
    LLM_TIMEOUT_MS,
    "Anthropic"
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Anthropic API error (${res.status}): ${errText.slice(0, 200)}`
    );
  }

  const data = await res.json();
  const block = data.content?.find(
    (b: { type: string; text?: string }) => b.type === "text"
  );
  return block?.text?.trim() ?? "";
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string
): Promise<string> {
  const targetModel = model || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    targetModel
  )}:generateContent`;

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.85 },
      }),
    },
    LLM_TIMEOUT_MS,
    "Gemini"
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
}

async function callOllama(
  systemPrompt: string,
  userPrompt: string,
  ollamaUrl: string,
  model: string
): Promise<string> {
  const baseUrl = validateOllamaUrl(ollamaUrl);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: model || "llama3.2",
        stream: false,
        options: { temperature: 0.85 },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    },
    OLLAMA_TIMEOUT_MS,
    "Ollama"
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Ollama error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.message?.content?.trim() ?? "";
}

/**
 * Dispatches a prompt to the configured external or local LLM provider.
 */
export async function invokeLLM(options: LLMCallOptions): Promise<string> {
  const { provider, systemPrompt, userPrompt, apiKey, model, ollamaUrl } =
    options;

  if (provider === "openai") {
    if (!apiKey) throw new Error("Chave da API OpenAI não informada.");
    return callOpenAI(systemPrompt, userPrompt, apiKey, model ?? "gpt-4o-mini");
  }
  if (provider === "anthropic") {
    if (!apiKey) throw new Error("Chave da API Anthropic não informada.");
    return callAnthropic(
      systemPrompt,
      userPrompt,
      apiKey,
      model ?? "claude-3-5-haiku-latest"
    );
  }
  if (provider === "gemini") {
    if (!apiKey) throw new Error("Chave da API Gemini não informada.");
    return callGemini(
      systemPrompt,
      userPrompt,
      apiKey,
      model ?? "gemini-2.5-flash"
    );
  }

  return callOllama(
    systemPrompt,
    userPrompt,
    ollamaUrl ?? "http://localhost:11434",
    model ?? "llama3.2"
  );
}

export interface TestConnectionOptions {
  provider: Exclude<LLMProvider, "local">;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  models?: string[];
  error?: string;
}

/**
 * Tests connectivity and credentials for an external LLM provider or local Ollama.
 * For Ollama, also discovers installed models via `/api/tags`.
 */
export async function testProviderConnection(
  options: TestConnectionOptions
): Promise<TestConnectionResult> {
  const { provider, model, ollamaUrl } = options;
  const apiKey = options.apiKey?.trim();

  try {
    if (provider === "openai") {
      if (!apiKey) {
        return { ok: false, error: "Chave da API OpenAI não informada." };
      }
      const res = await fetchWithTimeout(
        "https://api.openai.com/v1/models",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
        },
        LLM_TIMEOUT_MS,
        "OpenAI"
      );
      if (!res.ok) {
        const errText = await res.text();
        return {
          ok: false,
          error: `OpenAI API error (${res.status}): ${errText.slice(0, 200)}`,
        };
      }
      return { ok: true };
    }

    if (provider === "anthropic") {
      if (!apiKey) {
        return { ok: false, error: "Chave da API Anthropic não informada." };
      }
      const res = await fetchWithTimeout(
        "https://api.anthropic.com/v1/messages",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: model?.trim() || "claude-3-5-haiku-latest",
            max_tokens: 1,
            messages: [{ role: "user", content: "ping" }],
          }),
        },
        LLM_TIMEOUT_MS,
        "Anthropic"
      );
      if (!res.ok) {
        const errText = await res.text();
        return {
          ok: false,
          error: `Anthropic API error (${res.status}): ${errText.slice(0, 200)}`,
        };
      }
      return { ok: true };
    }

    if (provider === "gemini") {
      if (!apiKey) {
        return { ok: false, error: "Chave da API Gemini não informada." };
      }
      const res = await fetchWithTimeout(
        "https://generativelanguage.googleapis.com/v1beta/models",
        {
          method: "GET",
          headers: { "x-goog-api-key": apiKey },
        },
        LLM_TIMEOUT_MS,
        "Gemini"
      );
      if (!res.ok) {
        const errText = await res.text();
        return {
          ok: false,
          error: `Gemini API error (${res.status}): ${errText.slice(0, 200)}`,
        };
      }
      return { ok: true };
    }

    // Ollama
    const baseUrl = validateOllamaUrl(ollamaUrl);
    const res = await fetchWithTimeout(
      `${baseUrl}/api/tags`,
      { method: "GET" },
      OLLAMA_TIMEOUT_MS,
      "Ollama"
    );
    if (!res.ok) {
      const errText = await res.text();
      return {
        ok: false,
        error: `Ollama error (${res.status}): ${errText.slice(0, 200)}`,
      };
    }

    const data = await res.json();
    const models: string[] = Array.isArray(data?.models)
      ? data.models
          .map((m: { name?: unknown; model?: unknown }) =>
            typeof m?.name === "string"
              ? m.name
              : typeof m?.model === "string"
                ? m.model
                : ""
          )
          .filter(Boolean)
      : [];

    return { ok: true, models };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao testar conexão.",
    };
  }
}
