import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sanitizeText } from "../sanitizer";
import { analyzeText, detectLanguage, getVerdictLabel } from "../detector";
import { NextRequest } from "next/server";
import {
  enforceRateLimit,
  MAX_TEXT_LENGTH,
  parseJsonBody,
  validateTextInput,
} from "../apiGuard";
import {
  deleteDesktopApiKey,
  loadDesktopApiKey,
  saveDesktopApiKey,
} from "../desktopVault";
import {
  runHumanize,
  runHumanizeAndTranslate,
  runTranslate,
} from "../clientEngine";
import {
  buildHumanizePrompts,
  humanizeLocally,
  protectTerms,
  replaceClichePhrase,
} from "../humanizer";
import { detectPII, maskPII } from "../piiDetector";
import {
  invokeLLM,
  invokeLLMStream,
  testProviderConnection,
  validateOllamaUrl,
} from "../llmClient";
import { deflateRawSync } from "node:zlib";
import { extractTextFromDocxBuffer } from "../fileUtils";
import {
  addHistoryEntry,
  clearHistory,
  deletePreset,
  loadHistory,
  loadPresets,
  savePreset,
} from "../historyPresets";
import { isTauriRuntime } from "../runtime";
import { buildXRaySegments, computeWordDiff } from "../textDiff";
import { buildTranslatePrompts } from "../translator";

describe("sanitizeText", () => {
  it("removes zero-width watermarks, special spaces, and typographic AI markers", () => {
    const dirty =
      "Texto\u200B com\u200C marcações\u202Fde IA\u2014e \u201Caspas\u201D\u2026";
    const result = sanitizeText(dirty);

    assert.equal(
      result.cleanedText,
      'Texto com marcações de IA, e "aspas"...'
    );
    assert.equal(result.hiddenMarkersFound, 3);
    assert.equal(result.typographicMarkersFound, 4);
    assert.equal(result.totalMarkersFound, 7);
    assert.equal(result.riskLevel, "medium");
  });

  it("preserves ZWJ inside valid emoji sequences", () => {
    const emojiText = "Família 👨‍👩‍👧‍👦 reunida";
    const result = sanitizeText(emojiText);
    assert.equal(result.cleanedText, emojiText);
    assert.equal(result.hiddenMarkersFound, 0);
  });

  it("fixes Cyrillic homoglyphs mixed into Latin text", () => {
    // 'а' (U+0430) and 'е' (U+0435)
    const spoofed = "t\u0435st\u0430ndo";
    const result = sanitizeText(spoofed);
    assert.equal(result.cleanedText, "testando");
    assert.equal(result.hiddenMarkersFound, 2);
  });
});

describe("analyzeText & detectLanguage", () => {
  it("detects Portuguese vs English accurately", () => {
    assert.equal(
      detectLanguage("Isso é um teste para verificar o idioma do texto."),
      "pt"
    );
    assert.equal(
      detectLanguage("This is a test to verify the language of the text."),
      "en"
    );
  });

  it("scores cliché-heavy AI text higher than natural human text", () => {
    const aiText =
      "No cenário atual\u200B, a inteligência artificial desempenha um papel crucial na transformação digital\u2014especialmente na produção de conteúdo. Vale ressaltar que ferramentas modernas permitem otimizar fluxos de trabalho. Em suma, não apenas aceleram a entrega, mas também elevam o padrão.";
    const humanText =
      "Ontem fui ao mercado comprar café. Tava chovendo muito! Acabei voltando a pé porque o ônibus atrasou uns vinte minutos, mas pelo menos deu pra ouvir um podcast.";

    const aiRes = analyzeText(aiText, "pt");
    const humanRes = analyzeText(humanText, "pt");

    assert.ok(
      aiRes.aiProbability > humanRes.aiProbability,
      `Expected AI (${aiRes.aiProbability}) > Human (${humanRes.aiProbability})`
    );
    assert.ok(aiRes.flaggedPatterns.length > 0);
  });
});

describe("humanizeLocally", () => {
  it("removes hidden markers and replaces PT AI clichés", () => {
    const input =
      "Vale ressaltar que\u200B isso desempenha um papel crucial\u2014em suma, funciona.";
    const output = humanizeLocally(input, "pt");

    assert.ok(!output.includes("\u200B"));
    assert.ok(!output.includes("\u2014"));
    assert.ok(!/vale ressaltar/i.test(output));
    assert.ok(!/papel crucial/i.test(output));
  });

  it("respects intensity='light' by sanitizing and stripping blatant filler intros while preserving wording", () => {
    const ptInput =
      "Vale ressaltar que\u200B o sistema desempenha um papel crucial. Em suma, funciona.";
    const ptLight = humanizeLocally(ptInput, "pt", undefined, "natural", "light");
    assert.ok(!ptLight.includes("\u200B"));
    assert.ok(!/vale ressaltar/i.test(ptLight));
    assert.ok(/desempenha um papel crucial/i.test(ptLight));
    assert.ok(/em suma,/i.test(ptLight));

    const enInput =
      "It is worth noting that\u200B this is a testament to speed. Moreover, it works.";
    const enLight = humanizeLocally(enInput, "en", undefined, "natural", "light");
    assert.ok(!enLight.includes("\u200B"));
    assert.ok(!/it is worth noting that/i.test(enLight));
    assert.ok(/a testament to/i.test(enLight));
    assert.ok(/moreover,/i.test(enLight));
  });

  it("applies tone-aware connectors in 'balanced' mode for PT and EN", () => {
    const ptInput = "Além disso, o plano funciona. Em suma, vale a pena.";
    const ptCasual = humanizeLocally(ptInput, "pt", undefined, "casual", "balanced");
    const ptProf = humanizeLocally(ptInput, "pt", undefined, "professional", "balanced");
    const ptAcad = humanizeLocally(ptInput, "pt", undefined, "academic", "balanced");
    const ptNat = humanizeLocally(ptInput, "pt", undefined, "natural", "balanced");

    assert.ok(ptCasual.includes("E tem mais:"), `PT casual: ${ptCasual}`);
    assert.ok(ptCasual.includes("No fim das contas,"), `PT casual: ${ptCasual}`);
    assert.ok(ptProf.includes("Além disso,"), `PT prof: ${ptProf}`);
    assert.ok(ptProf.includes("Em resumo,"), `PT prof: ${ptProf}`);
    assert.ok(ptAcad.includes("Adicionalmente,"), `PT acad: ${ptAcad}`);
    assert.ok(ptAcad.includes("Em síntese,"), `PT acad: ${ptAcad}`);
    assert.notEqual(ptNat, ptAcad);

    const enInput = "Furthermore, the plan works. In conclusion, it helps.";
    const enCasual = humanizeLocally(enInput, "en", undefined, "casual", "balanced");
    const enProf = humanizeLocally(enInput, "en", undefined, "professional", "balanced");
    const enAcad = humanizeLocally(enInput, "en", undefined, "academic", "balanced");

    assert.ok(enCasual.includes("Plus,"), `EN casual: ${enCasual}`);
    assert.ok(enCasual.includes("All in all,"), `EN casual: ${enCasual}`);
    assert.ok(enProf.includes("Also,"), `EN prof: ${enProf}`);
    assert.ok(enProf.includes("In short,"), `EN prof: ${enProf}`);
    assert.ok(enAcad.includes("In addition,"), `EN acad: ${enAcad}`);
    assert.ok(enAcad.includes("In summary,"), `EN acad: ${enAcad}`);
  });

  it("splits long compound sentences in 'deep' mode while applying tone", () => {
    const ptInput =
      "O processo ficou mais rápido; além disso, a equipe ganhou clareza, além disso, os erros caíram.";
    const ptDeep = humanizeLocally(ptInput, "pt", undefined, "professional", "deep");
    assert.ok(!ptDeep.includes(";"), `Expected no semicolon: ${ptDeep}`);
    const ptSentences = ptDeep.split(/[.!?]\s+/).filter(Boolean);
    assert.ok(ptSentences.length >= 3, `Expected >= 3 sentences, got: ${ptDeep}`);

    const enInput =
      "The workflow is faster; moreover, the team communicates better, moreover, errors dropped.";
    const enDeep = humanizeLocally(enInput, "en", undefined, "academic", "deep");
    assert.ok(!enDeep.includes(";"), `Expected no semicolon: ${enDeep}`);
    const enSentences = enDeep.split(/[.!?]\s+/).filter(Boolean);
    assert.ok(enSentences.length >= 3, `Expected >= 3 sentences, got: ${enDeep}`);
  });
});

describe("buildTranslatePrompts", () => {
  it("builds translation prompts targeting the requested language", () => {
    const { systemPrompt, userPrompt } = buildTranslatePrompts(
      "Olá mundo",
      "es",
      "natural"
    );
    assert.ok(systemPrompt.includes("Spanish"));
    assert.ok(userPrompt.includes("Olá mundo"));
  });
});

describe("validateOllamaUrl", () => {
  it("allows default and localhost URLs and strips trailing slashes", () => {
    assert.equal(validateOllamaUrl(), "http://localhost:11434");
    assert.equal(
      validateOllamaUrl("http://127.0.0.1:11434/"),
      "http://127.0.0.1:11434"
    );
  });

  it("blocks non-localhost hosts, metadata IPs, credentials, and non-http protocols", () => {
    assert.throws(() => validateOllamaUrl("http://169.254.169.254/latest"));
    assert.throws(() => validateOllamaUrl("http://10.0.0.5:11434"));
    assert.throws(() => validateOllamaUrl("https://evil.example.com"));
    assert.throws(() => validateOllamaUrl("file:///etc/passwd"));
    assert.throws(() => validateOllamaUrl("http://user:pass@localhost:11434"));
  });
});

describe("buildHumanizePrompts & EN humanizeLocally", () => {
  it("builds prompts with language, tone, and intensity", () => {
    const { systemPrompt, userPrompt } = buildHumanizePrompts(
      "Sample text",
      "en",
      "casual",
      "deep"
    );
    assert.ok(systemPrompt.includes("English"));
    assert.ok(userPrompt.includes("Sample text"));
  });

  it("removes hidden markers and replaces EN AI clichés", () => {
    const input =
      "In today's ever-evolving landscape\u200B, it is worth noting that this\u2014is a testament to innovation.";
    const output = humanizeLocally(input, "en");
    assert.ok(!output.includes("\u200B"));
    assert.ok(!output.includes("\u2014"));
    assert.ok(!/it is worth noting that/i.test(output));
    assert.ok(!/a testament to/i.test(output));
  });
});

describe("apiGuard", () => {
  it("validates empty, oversized, and valid text inputs", () => {
    const empty = validateTextInput("   ", "Texto vazio");
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.equal(empty.response.status, 400);

    const tooLong = validateTextInput("a".repeat(MAX_TEXT_LENGTH + 1), "Vazio");
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) assert.equal(tooLong.response.status, 413);

    const valid = validateTextInput("Olá Pluma", "Vazio");
    assert.equal(valid.ok, true);
    if (valid.ok) assert.equal(valid.text, "Olá Pluma");
  });

  it("rejects malformed JSON bodies", async () => {
    const req = new NextRequest("http://localhost/api/humanize", {
      method: "POST",
      body: "{invalid-json",
      headers: { "content-type": "application/json" },
    });
    const parsed = await parseJsonBody(req);
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.response.status, 400);
  });

  it("enforces per-IP rate limiting", () => {
    const req = new NextRequest("http://localhost/api/humanize", {
      method: "POST",
      headers: { "x-real-ip": "203.0.113.42" },
    });
    const baseTime = 1_700_000_000_000;
    for (let i = 0; i < 40; i++) {
      assert.equal(enforceRateLimit(req, baseTime + i), null);
    }
    const blocked = enforceRateLimit(req, baseTime + 50);
    assert.ok(blocked !== null);
    assert.equal(blocked?.status, 429);
  });
});

describe("runtime detection", () => {
  it("returns false for isTauriRuntime in non-browser Node environment", () => {
    assert.equal(isTauriRuntime(), false);
  });
});

describe("getVerdictLabel & offline clientEngine", () => {
  it("returns Portuguese labels for all verdict values", () => {
    assert.equal(getVerdictLabel("human"), "Aspecto humano");
    assert.equal(getVerdictLabel("mixed"), "Sinais mistos");
    assert.equal(getVerdictLabel("ai"), "Provável IA");
  });

  it("runs local humanization without network fetch when provider is local", async () => {
    const result = await runHumanize({
      text: "Vale ressaltar que\u200B isso funciona\u2014em suma, é ótimo.",
      language: "pt",
      tone: "natural",
      intensity: "balanced",
      provider: "local",
      sanitizeOptions: {},
    });
    assert.equal(result.providerUsed, "local");
    assert.ok(!result.humanizedText.includes("\u200B"));
    assert.ok(!result.humanizedText.includes("\u2014"));
  });

  it("forwards tone and intensity to local humanization in runHumanize", async () => {
    const baseText =
      "Além disso, o projeto avançou; além disso, em suma, deu certo.";
    const casualLight = await runHumanize({
      text: baseText,
      language: "pt",
      tone: "casual",
      intensity: "light",
      provider: "local",
      sanitizeOptions: {},
    });
    const academicDeep = await runHumanize({
      text: baseText,
      language: "pt",
      tone: "academic",
      intensity: "deep",
      provider: "local",
      sanitizeOptions: {},
    });

    assert.ok(casualLight.humanizedText.includes(";"));
    assert.ok(!academicDeep.humanizedText.includes(";"));
    assert.ok(academicDeep.humanizedText.includes("Adicionalmente,"));
    assert.ok(academicDeep.humanizedText.includes("Em síntese,"));
  });

  it("handles non-JSON server error responses cleanly in runTranslate", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response("<html>502 Bad Gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      });

    try {
      await assert.rejects(
        () =>
          runTranslate({
            text: "Hello",
            targetLanguage: "pt",
            tone: "natural",
            provider: "openai",
            apiKey: "sk-test",
            sanitizeOptions: {},
          }),
        /HTTP 502/
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("translates raw input text directly via runTranslate", async () => {
    const originalFetch = globalThis.fetch;
    let capturedBody: Record<string, unknown> | null = null;
    globalThis.fetch = async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          translatedText: "Hello world",
          targetLanguage: "en",
          afterSanitize: {
            cleanedText: "Hello world",
            hiddenMarkersFound: 0,
            typographicMarkersFound: 0,
            totalMarkersFound: 0,
            riskLevel: "clean",
            details: [],
          },
          afterAnalysis: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      const res = await runTranslate({
        text: "Olá\u200B mundo\u2014teste",
        targetLanguage: "en",
        tone: "natural",
        provider: "openai",
        apiKey: "sk-test",
        sanitizeOptions: {},
      });
      assert.equal(res.translatedText, "Hello world");
      assert.equal(capturedBody?.["text"], "Olá\u200B mundo\u2014teste");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects local provider and chains humanize + translate in runHumanizeAndTranslate", async () => {
    await assert.rejects(
      () =>
        runHumanizeAndTranslate({
          text: "Texto",
          language: "pt",
          tone: "natural",
          intensity: "balanced",
          provider: "local",
          targetLanguage: "en",
          sanitizeOptions: {},
        }),
      /provedor de IA/
    );

    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}"));
      calls.push({ url, body });

      if (url === "/api/humanize") {
        return new Response(
          JSON.stringify({
            humanizedText: "Texto bem natural.",
            beforeSanitize: {
              cleanedText: "Texto",
              hiddenMarkersFound: 0,
              typographicMarkersFound: 0,
              totalMarkersFound: 0,
              riskLevel: "clean",
              details: [],
            },
            afterSanitize: {
              cleanedText: "Texto bem natural.",
              hiddenMarkersFound: 0,
              typographicMarkersFound: 0,
              totalMarkersFound: 0,
              riskLevel: "clean",
              details: [],
            },
            beforeAnalysis: {
              language: "pt",
              aiProbability: 60,
              verdict: "mixed",
              flaggedPatterns: [],
              metrics: {
                wordCount: 3,
                sentenceCount: 1,
                avgSentenceLength: 3,
                sentenceLengthStdDev: 0,
                typeTokenRatio: 1,
                clicheHits: 0,
                aiTransitionDensity: 0,
              },
            },
            afterAnalysis: {
              language: "pt",
              aiProbability: 15,
              verdict: "human",
              flaggedPatterns: [],
              metrics: {
                wordCount: 3,
                sentenceCount: 1,
                avgSentenceLength: 3,
                sentenceLengthStdDev: 0,
                typeTokenRatio: 1,
                clicheHits: 0,
                aiTransitionDensity: 0,
              },
            },
            providerUsed: "openai",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          translatedText: "Very natural text.",
          targetLanguage: "en",
          afterSanitize: {
            cleanedText: "Very natural text.",
            hiddenMarkersFound: 0,
            typographicMarkersFound: 0,
            totalMarkersFound: 0,
            riskLevel: "clean",
            details: [],
          },
          afterAnalysis: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      const result = await runHumanizeAndTranslate({
        text: "Vale ressaltar que é texto.",
        language: "pt",
        tone: "casual",
        intensity: "balanced",
        provider: "openai",
        apiKey: "sk-test",
        targetLanguage: "en",
        sanitizeOptions: {},
      });

      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, "/api/humanize");
      assert.equal(calls[1].url, "/api/translate");
      assert.equal(calls[1].body.text, "Texto bem natural.");
      assert.equal(result.humanizedText, "Texto bem natural.");
      assert.equal(result.translatedText, "Very natural text.");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("streams SSE chunks and returns final result in runHumanize when onChunk is provided", async () => {
    const originalFetch = globalThis.fetch;
    const chunks: string[] = [];
    const encoder = new TextEncoder();

    const finalResult = {
      humanizedText: "Texto final limpo.",
      beforeSanitize: {
        cleanedText: "Texto",
        hiddenMarkersFound: 0,
        typographicMarkersFound: 0,
        totalMarkersFound: 0,
        riskLevel: "clean",
        details: [],
      },
      afterSanitize: {
        cleanedText: "Texto final limpo.",
        hiddenMarkersFound: 0,
        typographicMarkersFound: 0,
        totalMarkersFound: 0,
        riskLevel: "clean",
        details: [],
      },
      beforeAnalysis: {
        language: "pt",
        aiProbability: 50,
        verdict: "mixed",
        flaggedPatterns: [],
        metrics: {
          wordCount: 3,
          sentenceCount: 1,
          avgSentenceLength: 3,
          sentenceLengthStdDev: 0,
          typeTokenRatio: 1,
          clicheHits: 0,
          aiTransitionDensity: 0,
        },
      },
      afterAnalysis: {
        language: "pt",
        aiProbability: 10,
        verdict: "human",
        flaggedPatterns: [],
        metrics: {
          wordCount: 3,
          sentenceCount: 1,
          avgSentenceLength: 3,
          sentenceLengthStdDev: 0,
          typeTokenRatio: 1,
          clicheHits: 0,
          aiTransitionDensity: 0,
        },
      },
      providerUsed: "openai",
    };

    globalThis.fetch = async () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('data: {"type":"chunk","text":"Texto "}\n\n')
          );
          controller.enqueue(
            encoder.encode('data: {"type":"chunk","text":"final limpo."}\n\n')
          );
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "done", result: finalResult })}\n\n`
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };

    try {
      const res = await runHumanize({
        text: "Texto",
        language: "pt",
        tone: "natural",
        intensity: "balanced",
        provider: "openai",
        apiKey: "sk-test",
        sanitizeOptions: {},
        onChunk: (delta) => chunks.push(delta),
      });

      assert.deepEqual(chunks, ["Texto ", "final limpo."]);
      assert.equal(res.humanizedText, "Texto final limpo.");
      assert.equal(res.providerUsed, "openai");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("invokeLLM", () => {
  it("requires an API key for external providers", async () => {
    await assert.rejects(
      () =>
        invokeLLM({
          provider: "openai",
          systemPrompt: "sys",
          userPrompt: "usr",
        }),
      /OpenAI/
    );
  });

  it("sends Gemini API key in x-goog-api-key header instead of URL query", async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};

    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = Object.fromEntries(
        new Headers(init?.headers).entries()
      );
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Texto humanizado" }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      const output = await invokeLLM({
        provider: "gemini",
        systemPrompt: "sys",
        userPrompt: "usr",
        apiKey: "gem-secret-123",
        model: "gemini-2.5-flash",
      });
      assert.equal(output, "Texto humanizado");
      assert.ok(!capturedUrl.includes("gem-secret-123"));
      assert.equal(capturedHeaders["x-goog-api-key"], "gem-secret-123");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("surfaces HTTP error details from providers", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response("Unauthorized", { status: 401 });

    try {
      await assert.rejects(
        () =>
          invokeLLM({
            provider: "anthropic",
            systemPrompt: "sys",
            userPrompt: "usr",
            apiKey: "bad-key",
          }),
        /Anthropic API error \(401\)/
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("testProviderConnection", () => {
  it("discovers Ollama models via /api/tags and validates Ollama URL", async () => {
    const invalidRes = await testProviderConnection({
      provider: "ollama",
      ollamaUrl: "https://evil.example.com",
    });
    assert.equal(invalidRes.ok, false);
    assert.ok(invalidRes.error?.includes("Host do Ollama não permitido"));

    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    globalThis.fetch = async (input) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          models: [{ name: "llama3.2:latest" }, { name: "qwen2.5:7b" }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      const okRes = await testProviderConnection({
        provider: "ollama",
        ollamaUrl: "http://127.0.0.1:11434/",
      });
      assert.equal(capturedUrl, "http://127.0.0.1:11434/api/tags");
      assert.equal(okRes.ok, true);
      assert.deepEqual(okRes.models, ["llama3.2:latest", "qwen2.5:7b"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("returns { ok: false, error } on missing API key or HTTP 401", async () => {
    const missingRes = await testProviderConnection({
      provider: "openai",
      apiKey: "   ",
    });
    assert.equal(missingRes.ok, false);
    assert.ok(missingRes.error?.includes("OpenAI"));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response("Unauthorized", { status: 401 });

    try {
      const unauthorizedRes = await testProviderConnection({
        provider: "openai",
        apiKey: "sk-bad",
      });
      assert.equal(unauthorizedRes.ok, false);
      assert.ok(unauthorizedRes.error?.includes("401"));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("tests Gemini using x-goog-api-key header instead of URL query", async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};

    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = Object.fromEntries(
        new Headers(init?.headers).entries()
      );
      return new Response(JSON.stringify({ models: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    try {
      const res = await testProviderConnection({
        provider: "gemini",
        apiKey: "gem-test-key",
      });
      assert.equal(res.ok, true);
      assert.ok(!capturedUrl.includes("gem-test-key"));
      assert.equal(capturedHeaders["x-goog-api-key"], "gem-test-key");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("invokeLLMStream", () => {
  it("parses OpenAI SSE stream chunks", async () => {
    const originalFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    const chunks: string[] = [];

    globalThis.fetch = async () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"Olá "}}]}\n\n'
            )
          );
          controller.enqueue(
            encoder.encode(
              'data: {"choices":[{"delta":{"content":"mundo"}}]}\n\ndata: [DONE]\n\n'
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };

    try {
      const full = await invokeLLMStream(
        {
          provider: "openai",
          systemPrompt: "sys",
          userPrompt: "usr",
          apiKey: "sk-test",
        },
        (delta) => chunks.push(delta)
      );
      assert.deepEqual(chunks, ["Olá ", "mundo"]);
      assert.equal(full, "Olá mundo");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("parses Anthropic SSE content_block_delta chunks", async () => {
    const originalFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    const chunks: string[] = [];

    globalThis.fetch = async () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi "}}\n\n'
            )
          );
          controller.enqueue(
            encoder.encode(
              'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"there"}}\n\n'
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };

    try {
      const full = await invokeLLMStream(
        {
          provider: "anthropic",
          systemPrompt: "sys",
          userPrompt: "usr",
          apiKey: "ant-test",
        },
        (delta) => chunks.push(delta)
      );
      assert.deepEqual(chunks, ["Hi ", "there"]);
      assert.equal(full, "Hi there");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("parses Gemini streamGenerateContent?alt=sse with x-goog-api-key header", async () => {
    const originalFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    const chunks: string[] = [];
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};

    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = Object.fromEntries(
        new Headers(init?.headers).entries()
      );
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"candidates":[{"content":{"parts":[{"text":"Bom "}]}}]}\n\n'
            )
          );
          controller.enqueue(
            encoder.encode(
              'data: {"candidates":[{"content":{"parts":[{"text":"dia"}]}}]}\n\n'
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };

    try {
      const full = await invokeLLMStream(
        {
          provider: "gemini",
          systemPrompt: "sys",
          userPrompt: "usr",
          apiKey: "gem-stream-key",
        },
        (delta) => chunks.push(delta)
      );
      assert.ok(capturedUrl.includes("streamGenerateContent?alt=sse"));
      assert.ok(!capturedUrl.includes("gem-stream-key"));
      assert.equal(capturedHeaders["x-goog-api-key"], "gem-stream-key");
      assert.deepEqual(chunks, ["Bom ", "dia"]);
      assert.equal(full, "Bom dia");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("parses Ollama NDJSON stream chunks", async () => {
    const originalFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    const chunks: string[] = [];

    globalThis.fetch = async () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('{"message":{"content":"Tudo "},"done":false}\n')
          );
          controller.enqueue(
            encoder.encode('{"message":{"content":"bem"},"done":true}\n')
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "application/x-ndjson" },
      });
    };

    try {
      const full = await invokeLLMStream(
        {
          provider: "ollama",
          systemPrompt: "sys",
          userPrompt: "usr",
          ollamaUrl: "http://localhost:11434",
        },
        (delta) => chunks.push(delta)
      );
      assert.deepEqual(chunks, ["Tudo ", "bem"]);
      assert.equal(full, "Tudo bem");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("textDiff (X-Ray & Word Diff)", () => {
  it("buildXRaySegments locates invisible markers, homoglyphs, and clichés without losing characters", () => {
    const input =
      "Vale ressaltar que\u200B isso\u202Ffunciona\u2014t\u0435ste.";
    const segments = buildXRaySegments(input, {}, [
      {
        phrase: "vale ressaltar",
        count: 1,
        severity: "high",
        reason: "Clichê de IA",
      },
    ]);

    assert.equal(segments.map((s) => s.text).join(""), input);

    const markers = segments.filter((s) => s.type === "marker");
    assert.equal(markers.length, 4);
    assert.equal(markers[0].label, "ZWSP");
    assert.equal(markers[0].codePoint, "U+200B");
    assert.equal(markers[1].label, "NNBSP");
    assert.equal(markers[2].label, "—");
    assert.equal(markers[3].category, "homoglyph");
    assert.equal(markers[3].label, "е→e");

    const cliches = segments.filter((s) => s.type === "cliche");
    assert.equal(cliches.length, 1);
    assert.match(cliches[0].text, /Vale ressaltar/i);
  });

  it("computeWordDiff produces equal, removed, and added tokens and handles edge cases", () => {
    assert.deepEqual(computeWordDiff("", ""), []);
    assert.deepEqual(computeWordDiff("olá", ""), [
      { type: "removed", value: "olá" },
    ]);
    assert.deepEqual(computeWordDiff("", "mundo"), [
      { type: "added", value: "mundo" },
    ]);
    assert.deepEqual(computeWordDiff("texto igual", "texto igual"), [
      { type: "equal", value: "texto igual" },
    ]);

    const diff = computeWordDiff(
      "O sistema desempenha um papel crucial hoje.",
      "O sistema faz muita diferença hoje."
    );
    assert.ok(diff.some((d) => d.type === "equal" && d.value.includes("O sistema")));
    assert.ok(
      diff.some((d) => d.type === "removed" && d.value.includes("desempenha"))
    );
    assert.ok(
      diff.some((d) => d.type === "added" && d.value.includes("diferença"))
    );
    assert.ok(diff.some((d) => d.type === "equal" && d.value.includes("hoje.")));
  });
});

describe("piiDetector", () => {
  it("detects emails, CPFs, phone numbers, and API tokens", () => {
    const sample =
      "Contato: maria@empresa.com, CPF 123.456.789-00, tel (11) 98765-4321 e chave sk-proj1234567890abcdef.";
    const matches = detectPII(sample);
    const types = matches.map((m) => m.type);

    assert.ok(types.includes("email"));
    assert.ok(types.includes("cpf"));
    assert.ok(types.includes("phone"));
    assert.ok(types.includes("token"));
  });

  it("masks detected PII with numbered placeholders", () => {
    const sample =
      "Envie para joao@teste.com ou ana@teste.com. CPF: 111.222.333-44.";
    const { maskedText, replacements } = maskPII(sample);

    assert.ok(maskedText.includes("[EMAIL_1]"));
    assert.ok(maskedText.includes("[EMAIL_2]"));
    assert.ok(maskedText.includes("[CPF_1]"));
    assert.ok(!maskedText.includes("joao@teste.com"));
    assert.ok(!maskedText.includes("111.222.333-44"));
    assert.equal(replacements.length, 3);
  });
});

describe("protected glossary & 1-click pattern fixes", () => {
  it("preserves protected terms, inline code, and URLs in protectTerms and humanizeLocally", () => {
    const input =
      "Vale ressaltar que `Next.js` e https://pluma.app desempenham um papel crucial no PlumaEngine.";
    const protectedRes = protectTerms(input, ["PlumaEngine"]);
    assert.ok(!protectedRes.protectedText.includes("PlumaEngine"));
    assert.ok(!protectedRes.protectedText.includes("`Next.js`"));
    assert.ok(!protectedRes.protectedText.includes("https://pluma.app"));
    assert.equal(protectedRes.restore(protectedRes.protectedText), input);

    const out = humanizeLocally(
      "Vale ressaltar que PlumaCore desempenha um papel crucial.",
      "pt",
      {},
      "natural",
      "balanced",
      ["PlumaCore"]
    );
    assert.ok(out.includes("PlumaCore"));
    assert.ok(!/vale ressaltar/i.test(out));
  });

  it("replaces flagged cliché phrases with 1 click via replaceClichePhrase", () => {
    const pt = replaceClichePhrase(
      "Vale ressaltar que isso funciona. Em suma, é bom.",
      "vale ressaltar",
      "pt"
    );
    assert.ok(pt.replacedCount >= 1);
    assert.ok(!/vale ressaltar/i.test(pt.updatedText));

    const en = replaceClichePhrase(
      "In conclusion, this is a testament to speed.",
      "a testament to",
      "en"
    );
    assert.ok(en.replacedCount >= 1);
    assert.ok(!/a testament to/i.test(en.updatedText));
    assert.ok(en.updatedText.includes("proof of"));
  });
});

describe("Onda 3: Spanish support, preserveMarkdown, DOCX import, history & presets", () => {
  it("detects Spanish, scores Spanish AI clichés, and humanizes Spanish locally", () => {
    const esAi =
      "En este contexto, la inteligencia artificial desempeña un papel crucial en la sociedad. Cabe destacar que ofrece una amplia gama de beneficios. En resumen, es fundamental destacar su impacto.";
    const esHuman =
      "Ayer fui al mercado por la tarde y compré fruta fresca para la cena. Llovía mucho pero llegué bien a casa.";

    assert.equal(detectLanguage(esAi), "es");
    assert.equal(detectLanguage(esHuman), "es");

    const aiRes = analyzeText(esAi, "es");
    const humanRes = analyzeText(esHuman, "es");
    assert.ok(aiRes.aiProbability > humanRes.aiProbability);
    assert.ok(aiRes.flaggedPatterns.length > 0);

    const out = humanizeLocally(esAi, "es", {}, "casual", "balanced");
    assert.ok(!/cabe destacar/i.test(out));
    assert.ok(!/desempeña un papel crucial/i.test(out));
  });

  it("respects preserveMarkdown option in humanizeLocally", () => {
    const md = "- **Título:** Vale ressaltar que isso funciona.";
    const kept = humanizeLocally(md, "pt", {}, "natural", "balanced", [], true);
    const stripped = humanizeLocally(
      md,
      "pt",
      {},
      "natural",
      "balanced",
      [],
      false
    );

    assert.ok(kept.includes("**Título:**"));
    assert.ok(!stripped.includes("**Título:**"));
    assert.ok(stripped.includes("Título:"));
  });

  it("extracts paragraph text from a minimal valid DOCX ZIP buffer", async () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      "<w:document><w:body>" +
      "<w:p><w:r><w:t>Primer párrafo.</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>Segundo </w:t></w:r><w:r><w:t>párrafo &amp; más.</w:t></w:r></w:p>" +
      "</w:body></w:document>";

    const fileName = Buffer.from("word/document.xml", "utf8");
    const compressed = deflateRawSync(Buffer.from(xml, "utf8"));

    // Local file header (30 bytes + filename)
    const lfh = Buffer.alloc(30 + fileName.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version
    lfh.writeUInt16LE(0, 6); // flags
    lfh.writeUInt16LE(8, 8); // deflate
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(Buffer.byteLength(xml, "utf8"), 22);
    lfh.writeUInt16LE(fileName.length, 26);
    fileName.copy(lfh, 30);

    // Central directory header (46 bytes + filename)
    const cdh = Buffer.alloc(46 + fileName.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10); // deflate
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(Buffer.byteLength(xml, "utf8"), 24);
    cdh.writeUInt16LE(fileName.length, 28);
    cdh.writeUInt32LE(0, 42); // offset of LFH
    fileName.copy(cdh, 46);

    const cdOffset = lfh.length + compressed.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const zipBuf = Buffer.concat([lfh, compressed, cdh, eocd]);
    const ab = zipBuf.buffer.slice(
      zipBuf.byteOffset,
      zipBuf.byteOffset + zipBuf.byteLength
    );

    const extracted = await extractTextFromDocxBuffer(ab);
    assert.equal(extracted, "Primer párrafo.\n\nSegundo párrafo & más.");
  });

  it("caps history at 15 items, clears history, and manages custom presets", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    for (let i = 1; i <= 18; i++) {
      addHistoryEntry(
        {
          id: `h-${i}`,
          timestamp: i * 1000,
          inputPreview: `Texto ${i}`,
          inputText: `Texto completo ${i}`,
          outputText: `Saída ${i}`,
          mode: "humanize",
          aiBefore: 70,
          aiAfter: 20,
        },
        mockStorage
      );
    }

    const hist = loadHistory(mockStorage);
    assert.equal(hist.length, 15);
    assert.equal(hist[0].id, "h-18");
    assert.equal(hist[14].id, "h-4");

    clearHistory(mockStorage);
    assert.equal(loadHistory(mockStorage).length, 0);

    savePreset(
      {
        id: "p-1",
        name: "Blog Técnico",
        tone: "casual",
        intensity: "balanced",
        protectedTerms: ["Pluma", "Next.js"],
      },
      mockStorage
    );
    assert.equal(loadPresets(mockStorage).length, 1);
    deletePreset("p-1", mockStorage);
    assert.equal(loadPresets(mockStorage).length, 0);
  });
});

describe("desktopVault", () => {
  it("no-ops safely outside Tauri runtime and invokes vault commands inside Tauri runtime", async () => {
    assert.equal(await loadDesktopApiKey("openai"), "");

    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      __TAURI_INTERNALS__: {
        invoke: async (cmd: string, args: Record<string, unknown>) => {
          calls.push({ cmd, args });
          if (cmd === "load_api_key") return "sk-vault-123";
          return null;
        },
      },
    };

    try {
      await saveDesktopApiKey("openai", "  sk-vault-123  ");
      const loaded = await loadDesktopApiKey("openai");
      await deleteDesktopApiKey("openai");

      assert.equal(loaded, "sk-vault-123");
      assert.deepEqual(
        calls.map((c) => c.cmd),
        ["save_api_key", "load_api_key", "delete_api_key"]
      );
      assert.equal(calls[0].args.apiKey, "sk-vault-123");
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});

describe("BugHunter TDD regressions", () => {
  it("testProviderConnection handles non-string apiKey/model without throwing TypeError", async () => {
    const res = await testProviderConnection({
      provider: "openai",
      apiKey: 12345 as unknown as string,
      model: ["bad"] as unknown as string,
    });
    assert.equal(res.ok, false);
    assert.ok(res.error);
  });

  it("extractTextFromDocxBuffer rejects out-of-bounds localHeaderOffset cleanly, decodes numeric entities, and handles self-closing <w:p/>", async () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      "<w:document><w:body>" +
      '<w:p w:rsidR="001"/>' +
      "<w:p><w:r><w:t>Texto &#8212; caf&#xE9;</w:t></w:r></w:p>" +
      "</w:body></w:document>";

    const fileName = Buffer.from("word/document.xml", "utf8");
    const compressed = deflateRawSync(Buffer.from(xml, "utf8"));

    const lfh = Buffer.alloc(30 + fileName.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(Buffer.byteLength(xml, "utf8"), 22);
    lfh.writeUInt16LE(fileName.length, 26);
    fileName.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + fileName.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(Buffer.byteLength(xml, "utf8"), 24);
    cdh.writeUInt16LE(fileName.length, 28);
    cdh.writeUInt32LE(0, 42);
    fileName.copy(cdh, 46);

    const cdOffset = lfh.length + compressed.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const validZip = Buffer.concat([lfh, compressed, cdh, eocd]);
    const validAb = validZip.buffer.slice(
      validZip.byteOffset,
      validZip.byteOffset + validZip.byteLength
    );
    const extracted = await extractTextFromDocxBuffer(validAb);
    assert.equal(extracted, "Texto — café");

    // Corrupt localHeaderOffset to point past buffer end -> must throw domain Error, not RangeError
    const corruptCdh = Buffer.from(cdh);
    corruptCdh.writeUInt32LE(999999, 42);
    const corruptZip = Buffer.concat([lfh, compressed, corruptCdh, eocd]);
    const corruptAb = corruptZip.buffer.slice(
      corruptZip.byteOffset,
      corruptZip.byteOffset + corruptZip.byteLength
    );
    await assert.rejects(
      () => extractTextFromDocxBuffer(corruptAb),
      (err: unknown) => err instanceof Error && !(err instanceof RangeError)
    );
  });

  it("replaceClichePhrase replaces Spanish AI clichés when language is es", () => {
    const input =
      "En resumen, esto desempeña un papel crucial en el panorama actual.";
    const res = replaceClichePhrase(input, "en resumen", "es");
    assert.equal(res.replacedCount, 1);
    assert.ok(!res.updatedText.includes("En resumen,"));
  });
});






