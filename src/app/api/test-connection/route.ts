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

  try {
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
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
      model: typeof body.model === "string" ? body.model : undefined,
      ollamaUrl:
        typeof body.ollamaUrl === "string" ? body.ollamaUrl : undefined,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Erro interno ao testar conexão." },
      { status: 500 }
    );
  }
}
