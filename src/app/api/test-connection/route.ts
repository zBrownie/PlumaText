import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, parseJsonBody } from "@/lib/apiGuard";
import { LLMProvider } from "@/lib/humanizer";
import { testProviderConnection } from "@/lib/llmClient";

interface TestConnectionBody {
  provider?: LLMProvider;
  apiKey?: string;
  model?: string;
  ollamaUrl?: string;
}

export async function POST(request: NextRequest) {
  const rateLimited = enforceRateLimit(request);
  if (rateLimited) return rateLimited;

  const parsed = await parseJsonBody<TestConnectionBody>(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  if (body.provider === "ollama") {
    return NextResponse.json(
      {
        error:
          "O Ollama local está disponível apenas no aplicativo desktop Pluma.",
      },
      { status: 400 }
    );
  }

  if (
    body.provider !== "openai" &&
    body.provider !== "anthropic" &&
    body.provider !== "gemini"
  ) {
    return NextResponse.json(
      { error: "Provedor inválido para teste de conexão." },
      { status: 400 }
    );
  }

  const result = await testProviderConnection({
    provider: body.provider,
    apiKey: body.apiKey,
    model: body.model,
    ollamaUrl: body.ollamaUrl,
  });

  return NextResponse.json(result);
}
