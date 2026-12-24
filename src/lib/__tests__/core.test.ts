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
import { runHumanize, runTranslate } from "../clientEngine";
import { buildHumanizePrompts, humanizeLocally } from "../humanizer";
import { invokeLLM, validateOllamaUrl } from "../llmClient";
import { isTauriRuntime } from "../runtime";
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
