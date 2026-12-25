"use client";

import React, { useEffect, useState } from "react";
import { runTestConnection } from "@/lib/clientEngine";
import { LLMProvider } from "@/lib/humanizer";
import { TestConnectionResult } from "@/lib/llmClient";
import { SanitizeOptions } from "@/lib/sanitizer";

interface SettingsDrawerProps {
  isDesktop: boolean;
  provider: LLMProvider;
  onProviderChange: (provider: LLMProvider) => void;
  model: string;
  onModelChange: (model: string) => void;
  apiKey: string;
  onApiKeyChange: (apiKey: string) => void;
  rememberApiKey: boolean;
  onRememberApiKeyChange: (remember: boolean) => void;
  ollamaUrl: string;
  onOllamaUrlChange: (url: string) => void;
  sanitizeOptions: SanitizeOptions;
  onSanitizeOptionsChange: React.Dispatch<React.SetStateAction<SanitizeOptions>>;
  preserveMarkdown: boolean;
  onPreserveMarkdownChange: (preserve: boolean) => void;
}

const SANITIZE_TOGGLES: Array<{
  key: keyof SanitizeOptions;
  label: string;
  hint: string;
}> = [
  {
    key: "removeZeroWidth",
    label: "Caracteres invisíveis",
    hint: "Remove códigos ocultos (U+200B, FEFF)",
  },
  {
    key: "removeBidiControls",
    label: "Controles de direção",
    hint: "Remove marcas bidirecionais ocultas",
  },
  {
    key: "removeVariationAndTags",
    label: "Tags e seletores ocultos",
    hint: "Limpa metadados de variação Unicode",
  },
  {
    key: "normalizeWhitespace",
    label: "Espaços especiais",
    hint: "Converte espaços estreitos/fixos em espaço comum",
  },
  {
    key: "normalizeTypography",
    label: "Pontuação típica de IA",
    hint: "Troca travessões (—), aspas curvas e reticências",
  },
  {
    key: "fixHomoglyphs",
    label: "Letras disfarçadas",
    hint: "Corrige homóglifos cirílicos e gregos",
  },
];

export function getProviderLabel(provider: LLMProvider): string {
  switch (provider) {
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Claude";
    case "gemini":
      return "Gemini";
    case "ollama":
      return "Ollama";
    default:
      return "Modo offline";
  }
}

export function SettingsDrawer({
  isDesktop,
  provider,
  onProviderChange,
  model,
  onModelChange,
  apiKey,
  onApiKeyChange,
  rememberApiKey,
  onRememberApiKeyChange,
  ollamaUrl,
  onOllamaUrlChange,
  sanitizeOptions,
  onSanitizeOptionsChange,
  preserveMarkdown,
  onPreserveMarkdownChange,
}: SettingsDrawerProps) {
  const [showAdvancedSanitize, setShowAdvancedSanitize] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [connectionStatus, setConnectionStatus] =
    useState<TestConnectionResult | null>(null);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [useCustomOllamaModel, setUseCustomOllamaModel] = useState(false);

  useEffect(() => {
    if (!isDesktop || provider !== "ollama") return;
    let cancelled = false;
    runTestConnection({ provider: "ollama", ollamaUrl }).then((res) => {
      if (cancelled) return;
      if (res.ok && res.models) {
        setOllamaModels(res.models);
      }
      setConnectionStatus(res);
    });
    return () => {
      cancelled = true;
    };
  }, [isDesktop, provider, ollamaUrl]);

  async function handleTestConnection() {
    if (provider === "local" || isTesting) return;
    setIsTesting(true);
    setConnectionStatus(null);
    try {
      const res = await runTestConnection({
        provider,
        apiKey: apiKey.trim() || undefined,
        model: model.trim() || undefined,
        ollamaUrl: ollamaUrl.trim() || undefined,
      });
      setConnectionStatus(res);
      if (provider === "ollama" && res.ok && res.models) {
        setOllamaModels(res.models);
        if (res.models.length > 0 && !model.trim()) {
          onModelChange(res.models[0]);
        }
      }
    } finally {
      setIsTesting(false);
    }
  }

  const activeCount = SANITIZE_TOGGLES.filter(
    (item) => sanitizeOptions[item.key]
  ).length;

  return (
    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-card)] shadow-[var(--shadow-card)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* IA & Tradução */}
        <div className="space-y-3">
          <div className="space-y-1">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              Como o texto é reescrito e traduzido
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              No modo offline, a análise e a limpeza funcionam direto no
              navegador sem custo. Conecte uma IA abaixo para reescrita avançada
              e tradução.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="pluma-provider"
                className="block text-xs text-[var(--text-secondary)] mb-1"
              >
                Provedor
              </label>
              <select
                id="pluma-provider"
                value={provider}
                onChange={(e) => {
                  setConnectionStatus(null);
                  setOllamaModels([]);
                  setUseCustomOllamaModel(false);
                  onProviderChange(e.target.value as LLMProvider);
                }}
                className="w-full h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <option value="local">
                  Modo offline (gratuito, sem chave)
                </option>
                <option value="openai">OpenAI (GPT-4o / 4o-mini)</option>
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="gemini">Google Gemini</option>
                {isDesktop && (
                  <option value="ollama">
                    Ollama (IA local no computador)
                  </option>
                )}
              </select>
              {!isDesktop && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Para usar Ollama local sem limites, use o app desktop Pluma.
                </p>
              )}
            </div>

            {provider !== "local" && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="pluma-model"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Modelo (opcional)
                  </label>
                  {provider === "ollama" && ollamaModels.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setUseCustomOllamaModel((v) => !v)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      {useCustomOllamaModel
                        ? "Escolher da lista"
                        : "Digitar manualmente"}
                    </button>
                  )}
                </div>

                {provider === "ollama" &&
                ollamaModels.length > 0 &&
                !useCustomOllamaModel ? (
                  <select
                    id="pluma-model"
                    value={
                      ollamaModels.includes(model)
                        ? model
                        : ollamaModels[0] ?? ""
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__custom__") {
                        setUseCustomOllamaModel(true);
                      } else {
                        onModelChange(val);
                      }
                    }}
                    className="w-full h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    <option value="__custom__">Outro modelo...</option>
                  </select>
                ) : (
                  <input
                    id="pluma-model"
                    type="text"
                    value={model}
                    onChange={(e) => onModelChange(e.target.value)}
                    placeholder={
                      provider === "openai"
                        ? "gpt-4o-mini"
                        : provider === "anthropic"
                          ? "claude-3-5-haiku-latest"
                          : provider === "gemini"
                            ? "gemini-2.5-flash"
                            : "llama3.2"
                    }
                    className="w-full h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  />
                )}
              </div>
            )}

            {provider !== "local" && provider !== "ollama" && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="pluma-api-key"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Chave de API
                  </label>
                  {apiKey && (
                    <button
                      type="button"
                      onClick={() => onApiKeyChange("")}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <input
                  id="pluma-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder="Cole sua chave de API"
                  autoComplete="off"
                  className="w-full h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
                <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberApiKey}
                    onChange={(e) => onRememberApiKeyChange(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>
                    {isDesktop
                      ? "Salvar chave no cofre local seguro do app desktop"
                      : "Lembrar chave neste navegador (senão, apaga ao fechar a aba)"}
                  </span>
                </label>
              </div>
            )}

            {isDesktop && provider === "ollama" && (
              <div>
                <label
                  htmlFor="pluma-ollama-url"
                  className="block text-xs text-[var(--text-secondary)] mb-1"
                >
                  Endereço do Ollama
                </label>
                <input
                  id="pluma-ollama-url"
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => {
                    setConnectionStatus(null);
                    onOllamaUrlChange(e.target.value);
                  }}
                  className="w-full h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
              </div>
            )}
          </div>

          {provider !== "local" && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting}
                className="h-8 px-3 rounded-lg text-xs font-medium bg-[var(--bg-page)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] disabled:opacity-50 transition-[colors,transform] duration-150 active:scale-[0.98]"
              >
                {isTesting
                  ? "Testando..."
                  : provider === "ollama"
                    ? "Testar conexão / Atualizar modelos"
                    : "Testar conexão"}
              </button>

              {connectionStatus && (
                <span
                  className={`text-xs ${
                    connectionStatus.ok
                      ? "text-emerald-600 dark:text-emerald-400 font-medium"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {connectionStatus.ok
                    ? provider === "ollama"
                      ? `Conectado · ${connectionStatus.models?.length ?? 0} ${
                          (connectionStatus.models?.length ?? 0) === 1
                            ? "modelo"
                            : "modelos"
                        }`
                      : "Conectado"
                    : connectionStatus.error || "Falha ao conectar."}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Opções avançadas de limpeza (recolhidas por padrão) */}
        <div className="pt-3 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setShowAdvancedSanitize((v) => !v)}
            aria-expanded={showAdvancedSanitize}
            className="flex items-center justify-between w-full text-left text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            <span>
              Opções avançadas de limpeza ({activeCount}/
              {SANITIZE_TOGGLES.length} ativas)
            </span>
            <svg
              className={`w-4 h-4 transition-transform duration-150 ${
                showAdvancedSanitize ? "rotate-180" : ""
              }`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>

          {showAdvancedSanitize && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-3 text-xs">
              {SANITIZE_TOGGLES.map(({ key, label, hint }) => (
                <label
                  key={key}
                  className="flex items-start gap-2.5 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg p-2.5 cursor-pointer hover:bg-[var(--bg-raised)] transition-colors duration-150"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(sanitizeOptions[key])}
                    onChange={(e) =>
                      onSanitizeOptionsChange((prev) => ({
                        ...prev,
                        [key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      {label}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {hint}
                    </div>
                  </div>
                </label>
              ))}
              <label className="flex items-start gap-2.5 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg p-2.5 cursor-pointer hover:bg-[var(--bg-raised)] transition-colors duration-150">
                <input
                  type="checkbox"
                  checked={preserveMarkdown}
                  onChange={(e) => onPreserveMarkdownChange(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    Preservar Markdown
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Mantém **negrito** em listas durante a humanização local
                  </div>
                </div>
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
