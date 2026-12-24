"use client";

import React, { useState } from "react";
import { LLMProvider } from "@/lib/humanizer";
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
}: SettingsDrawerProps) {
  const [showAdvancedSanitize, setShowAdvancedSanitize] = useState(false);

  const activeCount = SANITIZE_TOGGLES.filter(
    (item) => sanitizeOptions[item.key]
  ).length;

  return (
    <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-card)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-5">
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
                onChange={(e) =>
                  onProviderChange(e.target.value as LLMProvider)
                }
                className="w-full h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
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
                <label
                  htmlFor="pluma-model"
                  className="block text-xs text-[var(--text-secondary)] mb-1"
                >
                  Modelo (opcional)
                </label>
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
                  className="w-full h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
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
                  className="w-full h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
                <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberApiKey}
                    onChange={(e) => onRememberApiKeyChange(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>Lembrar chave neste navegador (senão, apaga ao fechar a aba)</span>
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
                  onChange={(e) => onOllamaUrlChange(e.target.value)}
                  className="w-full h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-xs text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
              </div>
            )}
          </div>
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
