"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { listen } from "@tauri-apps/api/event";
import {
  analyzeText,
  DetectionResult,
  getVerdictLabel,
  SupportedLanguage,
} from "@/lib/detector";
import {
  HumanizeIntensity,
  HumanizeTone,
  LLMProvider,
  replaceClichePhrase,
} from "@/lib/humanizer";
import { detectPII, maskPII, PIIMatch } from "@/lib/piiDetector";
import {
  runHumanize,
  runHumanizeAndTranslate,
  runTranslate,
} from "@/lib/clientEngine";
import { isTauriRuntime } from "@/lib/runtime";
import {
  SanitizeOptions,
  SanitizeResult,
  sanitizeText,
} from "@/lib/sanitizer";
import {
  TargetTranslationLanguage,
  TRANSLATION_LANGUAGES,
} from "@/lib/translator";
import {
  deleteDesktopApiKey,
  loadDesktopApiKey,
  sanitizeClipboardDesktop,
  saveDesktopApiKey,
  VaultProvider,
} from "@/lib/desktopVault";
import { downloadTextFile, readSupportedFile } from "@/lib/fileUtils";
import {
  addHistoryEntry,
  clearHistory,
  deletePreset,
  HistoryEntry,
  loadHistory,
  loadPresets,
  savePreset,
  StylePreset,
} from "@/lib/historyPresets";
import { buildXRaySegments, computeWordDiff } from "@/lib/textDiff";
import { BrandLogo } from "@/components/BrandLogo";
import { DiagnosticPanel } from "@/components/DiagnosticPanel";
import { DiffView } from "@/components/DiffView";
import { PwaInstallButton } from "@/components/PwaSupport";
import {
  getProviderLabel,
  SettingsDrawer,
} from "@/components/SettingsDrawer";
import { XRayView } from "@/components/XRayView";

const SAMPLE_PT =
  "No cenário atual\u200B, a inteligência artificial\u202Fdesempenha um papel crucial na transformação digital\u2014especialmente na produção de conteúdo.\u200C Vale ressaltar que\u202Fferramentas modernas permitem otimizar fluxos de trabalho; além disso, oferecem uma ampla gama de possibilidades. Em suma, não apenas aceleram a entrega, mas também elevam o padrão de qualidade\u2014tornando-se indispensáveis.";

const SAMPLE_EN =
  "In today's ever-evolving landscape\u200B, artificial intelligence\u202Fplays a pivotal role in modern workflows\u2014especially when teams delve into content creation.\u200D It is worth noting that\u202Fthese tools foster productivity; moreover, they offer a seamless experience. In conclusion, AI is not only a catalyst for speed, but also a testament to innovation.";

const STORAGE_KEY = "humantxt_llm_settings_v1";
const SESSION_API_KEY = "humantxt_session_api_key_v1";
const THEME_KEY = "humantxt_theme_v1";

type ThemeMode = "light" | "dark";

function loadSavedSettings(): {
  provider: LLMProvider;
  apiKey: string;
  rememberApiKey: boolean;
  model: string;
  ollamaUrl: string;
} {
  const defaults = {
    provider: "local" as LLMProvider,
    apiKey: "",
    rememberApiKey: false,
    model: "",
    ollamaUrl: "http://localhost:11434",
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const sessionKey = sessionStorage.getItem(SESSION_API_KEY) ?? "";
    if (!raw) {
      return { ...defaults, apiKey: sessionKey };
    }
    const parsed = JSON.parse(raw);
    const savedProvider: LLMProvider = parsed.provider ?? defaults.provider;
    const provider: LLMProvider =
      savedProvider === "ollama" && !isTauriRuntime()
        ? "local"
        : savedProvider;
    const rememberApiKey = Boolean(parsed.rememberApiKey);
    const apiKey = rememberApiKey
      ? parsed.apiKey ?? ""
      : sessionKey;
    return {
      provider,
      apiKey,
      rememberApiKey,
      model: parsed.model ?? defaults.model,
      ollamaUrl: parsed.ollamaUrl ?? defaults.ollamaUrl,
    };
  } catch {
    return defaults;
  }
}

function loadInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function getScoreTagClasses(aiProbability: number): string {
  if (aiProbability >= 62) {
    return "bg-red-600/10 text-red-700 border-red-600/20 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/25";
  }
  if (aiProbability >= 36) {
    return "bg-amber-600/10 text-amber-800 border-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25";
  }
  return "bg-emerald-600/10 text-emerald-700 border-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25";
}

export default function HumanTxtApp() {
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [inputText, setInputText] = useState<string>(SAMPLE_PT);
  const [outputText, setOutputText] = useState<string>("");
  const [language, setLanguage] = useState<SupportedLanguage | "auto">("auto");
  const [tone, setTone] = useState<HumanizeTone>("natural");
  const [intensity, setIntensity] = useState<HumanizeIntensity>("balanced");

  const [initialSettings] = useState(loadSavedSettings);
  const [provider, setProvider] = useState<LLMProvider>(
    initialSettings.provider
  );
  const [apiKey, setApiKey] = useState<string>(initialSettings.apiKey);
  const [rememberApiKey, setRememberApiKey] = useState<boolean>(
    initialSettings.rememberApiKey
  );
  const [model, setModel] = useState<string>(initialSettings.model);
  const [ollamaUrl, setOllamaUrl] = useState<string>(initialSettings.ollamaUrl);
  const [showSettings, setShowSettings] = useState<boolean>(false);

  const [sanitizeOptions, setSanitizeOptions] = useState<SanitizeOptions>({
    removeZeroWidth: true,
    removeBidiControls: true,
    removeVariationAndTags: true,
    normalizeWhitespace: true,
    normalizeTypography: true,
    fixHomoglyphs: true,
  });

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [targetLang, setTargetLang] = useState<TargetTranslationLanguage>("en");
  const [copied, setCopied] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [afterAnalysis, setAfterAnalysis] = useState<DetectionResult | null>(
    null
  );
  const [afterSanitize, setAfterSanitize] = useState<SanitizeResult | null>(
    null
  );
  const [inputViewMode, setInputViewMode] = useState<"edit" | "xray">("edit");
  const [outputViewMode, setOutputViewMode] = useState<"result" | "diff">(
    "result"
  );
  const [showGlossary, setShowGlossary] = useState<boolean>(false);
  const [protectedTermsInput, setProtectedTermsInput] = useState<string>("");
  const [preserveMarkdown, setPreserveMarkdown] = useState<boolean>(true);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [presets, setPresets] = useState<StylePreset[]>(() => loadPresets());
  const [presetNameInput, setPresetNameInput] = useState<string>("");
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const outputSectionRef = useRef<HTMLElement | null>(null);
  const [piiPrompt, setPiiPrompt] = useState<{
    action: "humanize" | "translate" | "humanizeAndTranslate";
    matches: PIIMatch[];
  } | null>(null);
  const [clipboardToast, setClipboardToast] = useState<string | null>(null);

  function scrollToOutputOnMobile() {
    if (typeof window === "undefined" || window.innerWidth >= 1024) return;
    requestAnimationFrame(() => {
      outputSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  }

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const desktop = isClient && isTauriRuntime();
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          provider,
          rememberApiKey,
          ...(rememberApiKey && !desktop ? { apiKey } : {}),
          model,
          ollamaUrl,
        })
      );
      if (desktop) {
        sessionStorage.removeItem(SESSION_API_KEY);
        if (provider !== "local" && provider !== "ollama") {
          const vaultProvider = provider as VaultProvider;
          if (rememberApiKey) {
            void saveDesktopApiKey(vaultProvider, apiKey);
          } else {
            void deleteDesktopApiKey(vaultProvider);
          }
        }
      } else if (rememberApiKey) {
        sessionStorage.removeItem(SESSION_API_KEY);
      } else if (apiKey) {
        sessionStorage.setItem(SESSION_API_KEY, apiKey);
      } else {
        sessionStorage.removeItem(SESSION_API_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [isClient, provider, apiKey, rememberApiKey, model, ollamaUrl]);

  useEffect(() => {
    if (!isClient || !isTauriRuntime()) return;
    if (!rememberApiKey || provider === "local" || provider === "ollama") return;
    let cancelled = false;
    loadDesktopApiKey(provider as VaultProvider)
      .then((savedKey) => {
        if (!cancelled && savedKey) {
          setApiKey(savedKey);
        }
      })
      .catch(() => {
        // ignore vault read errors
      });
    return () => {
      cancelled = true;
    };
  }, [isClient, provider, rememberApiKey]);

  useEffect(() => {
    if (!isClient || !isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    listen<number>("pluma://clipboard-cleaned", (event) => {
      const count = event.payload ?? 0;
      setClipboardToast(
        count > 0
          ? `Área de transferência limpa: ${count} ${
              count === 1 ? "marca removida" : "marcas removidas"
            }.`
          : "Área de transferência já estava limpa."
      );
      setTimeout(() => setClipboardToast(null), 3000);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // ignore event listener errors outside Tauri
      });

    const onKeyDown = async (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        try {
          const clipText = await navigator.clipboard.readText();
          if (!clipText) return;
          const { cleanedText } = await sanitizeClipboardDesktop(clipText);
          await navigator.clipboard.writeText(cleanedText);
        } catch {
          // ignore clipboard permission errors
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (unlisten) unlisten();
    };
  }, [isClient]);

  const liveSanitize = useMemo(
    () => sanitizeText(inputText, sanitizeOptions),
    [inputText, sanitizeOptions]
  );

  const liveAnalysis = useMemo(
    () => analyzeText(inputText, language === "auto" ? undefined : language),
    [inputText, language]
  );

  const xraySegments = useMemo(
    () =>
      inputViewMode === "xray"
        ? buildXRaySegments(
            inputText,
            sanitizeOptions,
            liveAnalysis.flaggedPatterns
          )
        : [],
    [inputViewMode, inputText, sanitizeOptions, liveAnalysis.flaggedPatterns]
  );

  const diffTokens = useMemo(
    () =>
      outputViewMode === "diff" && outputText
        ? computeWordDiff(inputText, outputText)
        : [],
    [outputViewMode, inputText, outputText]
  );

  const protectedTerms = useMemo(
    () =>
      protectedTermsInput
        .split(/[,;\n]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    [protectedTermsInput]
  );

  async function executeHumanize(textToSend: string) {
    setIsProcessing(true);
    setErrorMsg(null);
    setFallbackNotice(null);
    setOutputText("");
    setAfterAnalysis(null);
    setAfterSanitize(null);
    scrollToOutputOnMobile();

    try {
      const data = await runHumanize({
        text: textToSend,
        language,
        tone,
        intensity,
        provider,
        apiKey: apiKey.trim() || undefined,
        model: model.trim() || undefined,
        ollamaUrl: ollamaUrl.trim() || undefined,
        sanitizeOptions,
        protectedTerms,
        preserveMarkdown,
        onChunk: (chunk) => setOutputText((prev) => prev + chunk),
      });

      setOutputText(data.humanizedText);
      setAfterAnalysis(data.afterAnalysis);
      setAfterSanitize(data.afterSanitize);
      setHistory(
        addHistoryEntry({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          inputPreview: textToSend.trim().slice(0, 80),
          inputText: textToSend,
          outputText: data.humanizedText,
          mode: "humanize",
          aiBefore: data.beforeAnalysis.aiProbability,
          aiAfter: data.afterAnalysis.aiProbability,
        })
      );
      if (data.fallbackReason) {
        setFallbackNotice(data.fallbackReason);
      }
      scrollToOutputOnMobile();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro inesperado ao humanizar"
      );
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleHumanize() {
    if (!inputText.trim()) return;
    if (provider !== "local" && provider !== "ollama") {
      const matches = detectPII(inputText);
      if (matches.length > 0) {
        setPiiPrompt({ action: "humanize", matches });
        return;
      }
    }
    await executeHumanize(inputText);
  }

  function handleCleanOnly() {
    setErrorMsg(null);
    setFallbackNotice(null);
    const cleaned = liveSanitize.cleanedText;
    setOutputText(cleaned);
    setAfterSanitize(sanitizeText(cleaned, sanitizeOptions));
    const cleanedAnalysis = analyzeText(
      cleaned,
      language === "auto" ? undefined : language
    );
    setAfterAnalysis(cleanedAnalysis);
    setHistory(
      addHistoryEntry({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        inputPreview: inputText.trim().slice(0, 80),
        inputText,
        outputText: cleaned,
        mode: "clean",
        aiBefore: liveAnalysis.aiProbability,
        aiAfter: cleanedAnalysis.aiProbability,
      })
    );
    scrollToOutputOnMobile();
  }

  async function handleCopy() {
    if (!outputText) return;
    try {
      await navigator.clipboard.writeText(outputText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg(
        "Não foi possível copiar automaticamente. Selecione o texto e copie manualmente."
      );
    }
  }

  async function executeTranslate(sourceText: string) {
    setIsTranslating(true);
    setErrorMsg(null);
    setFallbackNotice(null);
    setOutputText("");
    setAfterAnalysis(null);
    setAfterSanitize(null);
    scrollToOutputOnMobile();

    try {
      const data = await runTranslate({
        text: sourceText,
        targetLanguage: targetLang,
        tone,
        provider,
        apiKey: apiKey.trim() || undefined,
        model: model.trim() || undefined,
        ollamaUrl: ollamaUrl.trim() || undefined,
        sanitizeOptions,
        protectedTerms,
        onChunk: (chunk) => setOutputText((prev) => prev + chunk),
      });

      setOutputText(data.translatedText);
      setAfterSanitize(data.afterSanitize);
      setAfterAnalysis(data.afterAnalysis);
      setHistory(
        addHistoryEntry({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          inputPreview: sourceText.trim().slice(0, 80),
          inputText: sourceText,
          outputText: data.translatedText,
          mode: "translate",
          aiBefore: liveAnalysis.aiProbability,
          aiAfter: data.afterAnalysis?.aiProbability ?? null,
        })
      );
      scrollToOutputOnMobile();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro inesperado ao traduzir"
      );
    } finally {
      setIsTranslating(false);
    }
  }

  async function handleTranslate() {
    const sourceText = outputText.trim() ? outputText : inputText;
    if (!sourceText.trim() || provider === "local") return;
    if (provider !== "ollama") {
      const matches = detectPII(sourceText);
      if (matches.length > 0) {
        setPiiPrompt({ action: "translate", matches });
        return;
      }
    }
    await executeTranslate(sourceText);
  }

  async function executeHumanizeAndTranslate(textToSend: string) {
    setIsProcessing(true);
    setIsTranslating(true);
    setErrorMsg(null);
    setFallbackNotice(null);
    setOutputText("");
    setAfterAnalysis(null);
    setAfterSanitize(null);
    scrollToOutputOnMobile();

    try {
      const data = await runHumanizeAndTranslate({
        text: textToSend,
        language,
        tone,
        intensity,
        provider,
        apiKey: apiKey.trim() || undefined,
        model: model.trim() || undefined,
        ollamaUrl: ollamaUrl.trim() || undefined,
        sanitizeOptions,
        protectedTerms,
        preserveMarkdown,
        targetLanguage: targetLang,
        onChunk: (chunk) => setOutputText((prev) => prev + chunk),
      });

      setOutputText(data.translatedText);
      setAfterSanitize(data.afterSanitize);
      setAfterAnalysis(data.afterAnalysis);
      setHistory(
        addHistoryEntry({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          inputPreview: textToSend.trim().slice(0, 80),
          inputText: textToSend,
          outputText: data.translatedText,
          mode: "humanizeAndTranslate",
          aiBefore: data.beforeAnalysis.aiProbability,
          aiAfter: data.afterAnalysis?.aiProbability ?? null,
        })
      );
      if (data.fallbackReason) {
        setFallbackNotice(data.fallbackReason);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Erro inesperado ao humanizar e traduzir"
      );
    } finally {
      setIsProcessing(false);
      setIsTranslating(false);
    }
  }

  async function handleHumanizeAndTranslate() {
    if (!inputText.trim() || provider === "local") return;
    if (provider !== "ollama") {
      const matches = detectPII(inputText);
      if (matches.length > 0) {
        setPiiPrompt({ action: "humanizeAndTranslate", matches });
        return;
      }
    }
    await executeHumanizeAndTranslate(inputText);
  }

  async function handlePiiConfirm(maskBeforeSending: boolean) {
    if (!piiPrompt) return;
    const { action } = piiPrompt;
    setPiiPrompt(null);

    const rawSource =
      action === "translate" && outputText.trim() ? outputText : inputText;
    const finalSource = maskBeforeSending
      ? maskPII(rawSource).maskedText
      : rawSource;

    if (action === "humanize") {
      await executeHumanize(finalSource);
    } else if (action === "translate") {
      await executeTranslate(finalSource);
    } else {
      await executeHumanizeAndTranslate(finalSource);
    }
  }

  function handleApplyPatternFix(phrase: string) {
    const { updatedText, replacedCount } = replaceClichePhrase(
      inputText,
      phrase,
      liveAnalysis.language
    );
    if (replacedCount > 0) {
      setInputText(updatedText);
    }
  }

  async function handleFileImport(file: File) {
    setErrorMsg(null);
    try {
      const content = await readSupportedFile(file);
      setInputText(content);
      setOutputText("");
      setAfterAnalysis(null);
      setAfterSanitize(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao importar arquivo."
      );
    }
  }

  function handleSavePreset() {
    const name = presetNameInput.trim();
    if (!name) return;
    const next = savePreset({
      id: `${Date.now()}`,
      name,
      tone,
      intensity,
      protectedTerms,
    });
    setPresets(next);
    setPresetNameInput("");
  }

  function handleApplyPreset(presetId: string) {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setTone(found.tone);
    setIntensity(found.intensity);
    setProtectedTermsInput(found.protectedTerms.join(", "));
  }

  const isDesktop = isClient && isTauriRuntime();
  const activeProviderLabel = !isClient
    ? "Modo offline"
    : getProviderLabel(provider);

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--bg-page)]/92 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <BrandLogo />

          <div className="flex items-center gap-2">
            <PwaInstallButton />
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              aria-label="Histórico recente"
              className={`h-9 inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg text-xs font-medium border transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                showHistory
                  ? "bg-[var(--text-primary)] text-[var(--bg-page)] border-transparent"
                  : "bg-[var(--bg-card)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)]"
              }`}
            >
              <svg
                className="w-3.5 h-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              <span className="hidden sm:inline">Histórico</span>
              {isClient && history.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded font-mono tabular-nums text-[11px] ${
                    showHistory
                      ? "bg-[var(--bg-page)]/20 text-[var(--bg-page)]"
                      : "bg-[var(--bg-raised)] text-[var(--text-primary)]"
                  }`}
                >
                  {history.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              aria-expanded={showSettings}
              className={`h-9 inline-flex items-center gap-2 px-2.5 sm:px-3 rounded-lg text-xs font-medium border transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                showSettings
                  ? "bg-[var(--text-primary)] text-[var(--bg-page)] border-transparent"
                  : "bg-[var(--bg-card)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)]"
              }`}
            >
              <svg
                className="w-4 h-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
              <span>Configurações</span>
              <span className="hidden sm:inline font-mono text-[11px] opacity-75 font-normal">
                · {activeProviderLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setTheme((t) => (t === "dark" ? "light" : "dark"))
              }
              aria-label="Alternar tema claro e escuro"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {isClient && theme === "dark" ? (
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2" />
                  <path d="M12 20v2" />
                  <path d="m4.93 4.93 1.41 1.41" />
                  <path d="m17.66 17.66 1.41 1.41" />
                  <path d="M2 12h2" />
                  <path d="M20 12h2" />
                  <path d="m6.34 17.66-1.41 1.41" />
                  <path d="m19.07 4.93-1.41 1.41" />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      {showSettings && (
        <SettingsDrawer
          isDesktop={isDesktop}
          provider={provider}
          onProviderChange={setProvider}
          model={model}
          onModelChange={setModel}
          apiKey={apiKey}
          onApiKeyChange={setApiKey}
          rememberApiKey={rememberApiKey}
          onRememberApiKeyChange={setRememberApiKey}
          ollamaUrl={ollamaUrl}
          onOllamaUrlChange={setOllamaUrl}
          sanitizeOptions={sanitizeOptions}
          onSanitizeOptionsChange={setSanitizeOptions}
          preserveMarkdown={preserveMarkdown}
          onPreserveMarkdownChange={setPreserveMarkdown}
        />
      )}

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5">
        {/* Editorial Studio Header & Controls Strip */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
          <div className="space-y-1">
            <h1 className="font-serif text-xl sm:text-[26px] font-medium tracking-tight text-[var(--text-primary)] leading-tight">
              Revisão editorial, limpeza de marcas e humanização
            </h1>
            <p className="text-xs sm:text-[13px] text-[var(--text-secondary)]">
              Inspecione sinais invisíveis de IA, remova marcadores ocultos sem alterar palavras ou reescreva com cadência natural.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-xl p-2 sm:p-1.5 shadow-2xs">
            <select
              aria-label="Tom do texto"
              title="Define o estilo dos conectivos e expressões (funciona no modo offline e com IA)"
              value={tone}
              onChange={(e) => setTone(e.target.value as HumanizeTone)}
              className="w-full min-w-0 sm:w-auto h-10 sm:h-8 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-2.5 text-base sm:text-xs font-medium text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <option value="natural">Tom: Natural</option>
              <option value="casual">Tom: Casual</option>
              <option value="professional">Tom: Profissional</option>
              <option value="academic">Tom: Acadêmico</option>
            </select>

            <select
              aria-label="Nível de reescrita"
              title="Leve: limpa marcas e introduções; Equilibrada: adapta clichês ao tom; Profunda: também divide frases longas (funciona no modo offline e com IA)"
              value={intensity}
              onChange={(e) =>
                setIntensity(e.target.value as HumanizeIntensity)
              }
              className="w-full min-w-0 sm:w-auto h-10 sm:h-8 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-2.5 text-base sm:text-xs font-medium text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <option value="light">Reescrita: Leve</option>
              <option value="balanced">Reescrita: Equilibrada</option>
              <option value="deep">Reescrita: Profunda</option>
            </select>

            <select
              aria-label="Idioma do texto"
              value={language}
              onChange={(e) =>
                setLanguage(e.target.value as SupportedLanguage | "auto")
              }
              className="w-full min-w-0 sm:w-auto h-10 sm:h-8 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-2.5 text-base sm:text-xs font-medium text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <option value="auto">
                Idioma: Auto ({liveAnalysis.language.toUpperCase()})
              </option>
              <option value="pt">Português</option>
              <option value="en">Inglês</option>
              <option value="es">Espanhol</option>
            </select>

            {presets.length > 0 && (
              <select
                aria-label="Presets de estilo"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) handleApplyPreset(e.target.value);
                  e.target.value = "";
                }}
                className="w-full min-w-0 sm:w-auto h-10 sm:h-8 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-2.5 text-base sm:text-xs font-medium text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <option value="" disabled>
                  Aplicar preset...
                </option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowGlossary((v) => !v)}
              aria-expanded={showGlossary}
              title="Defina termos protegidos e salve presets de estilo"
              className={`col-span-2 sm:col-span-1 h-10 sm:h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                showGlossary || protectedTerms.length > 0
                  ? "bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--text-primary)]"
                  : "bg-[var(--bg-page)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span>Termos &amp; Presets</span>
              {protectedTerms.length > 0 && (
                <span className="px-1 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-mono font-semibold tabular-nums">
                  {protectedTerms.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {showHistory && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-2xl p-4 sm:p-5 space-y-3 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Histórico recente (últimos 15)
              </span>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearHistory();
                    setHistory([]);
                  }}
                  className="min-h-[36px] sm:min-h-0 text-xs text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded px-2 py-1"
                >
                  Limpar histórico
                </button>
              )}
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Nenhuma execução salva ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setInputText(item.inputText);
                      setOutputText(item.outputText);
                      setShowHistory(false);
                    }}
                    className="text-left p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/40 hover:bg-[var(--bg-raised)] transition-colors space-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                      <span className="uppercase font-medium text-[var(--accent)]">
                        {item.mode}
                      </span>
                      <span>
                        {item.aiBefore}% → {item.aiAfter ?? "—"}%
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-primary)] truncate">
                      {item.inputPreview || "(vazio)"}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {showGlossary && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-2xl p-4 sm:p-5 space-y-3 shadow-[var(--shadow-card)]">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <label
                htmlFor="pluma-glossary"
                className="text-xs font-medium text-[var(--text-secondary)] shrink-0"
              >
                Termos protegidos (vírgula):
              </label>
              <input
                id="pluma-glossary"
                type="text"
                value={protectedTermsInput}
                onChange={(e) => setProtectedTermsInput(e.target.value)}
                placeholder="Ex.: Pluma, Next.js, API, LGPD"
                className="flex-1 h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-2 flex-1">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  placeholder="Nome do preset (ex: Blog Casual)"
                  className="h-10 sm:h-9 flex-1 sm:max-w-xs bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-3 text-base sm:text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={handleSavePreset}
                  disabled={!presetNameInput.trim()}
                  className="h-10 sm:h-9 px-3.5 rounded-lg text-xs font-medium bg-[var(--bg-raised)] border border-[var(--border-hairline)] text-[var(--text-primary)] disabled:opacity-40 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Salvar preset
                </button>
              </div>
              {presets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {presets.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-lg bg-[var(--bg-page)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]"
                    >
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(p.id)}
                        className="hover:text-[var(--text-primary)] font-medium py-1"
                      >
                        {p.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPresets(deletePreset(p.id))}
                        aria-label={`Remover preset ${p.name}`}
                        className="text-[var(--text-muted)] hover:text-red-600 px-1.5 py-1 rounded"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {piiPrompt && (
          <div className="bg-amber-600/10 border border-amber-600/25 text-amber-900 dark:text-amber-200 px-4 py-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div>
              <strong className="font-semibold">
                Detectamos possíveis dados sensíveis
              </strong>{" "}
              (
              {Array.from(
                new Set(piiPrompt.matches.map((m) => m.label))
              ).join(", ")}
              ). Deseja mascarar antes de enviar para a IA?
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handlePiiConfirm(true)}
                className="h-8 px-3 rounded-lg font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors"
              >
                Mascarar e enviar
              </button>
              <button
                type="button"
                onClick={() => handlePiiConfirm(false)}
                className="h-8 px-3 rounded-lg font-medium bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] transition-colors"
              >
                Enviar mesmo assim
              </button>
              <button
                type="button"
                onClick={() => setPiiPrompt(null)}
                className="h-8 px-2.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {clipboardToast && (
          <div
            role="status"
            aria-live="polite"
            className="bg-emerald-600/10 border border-emerald-600/20 text-emerald-700 dark:text-emerald-300 px-4 py-2.5 rounded-xl text-xs"
          >
            {clipboardToast}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="bg-red-600/10 border border-red-600/20 text-red-700 dark:text-red-300 px-4 py-3 rounded-xl text-xs"
          >
            {errorMsg}
          </div>
        )}
        {fallbackNotice && (
          <div
            role="status"
            aria-live="polite"
            className="bg-amber-600/10 border border-amber-600/20 text-amber-800 dark:text-amber-300 px-4 py-3 rounded-xl text-xs"
          >
            Aviso: {fallbackNotice}
          </div>
        )}

        {/* Dual Editorial Panes */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Input Pane */}
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFileImport(file);
            }}
            className={`bg-[var(--bg-card)] border rounded-2xl p-4 sm:p-6 flex flex-col gap-3.5 sm:gap-4 shadow-[var(--shadow-card)] focus-within:border-[var(--border-strong)] transition-colors duration-150 ${
              isDraggingFile
                ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                : "border-[var(--border-hairline)]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.docx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileImport(file);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  01 · Original
                </span>
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Importar arquivo .txt, .md ou .docx (ou arraste aqui)"
                    className="min-h-[34px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Importar
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputText(SAMPLE_PT)}
                    className="min-h-[34px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Exemplo PT
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputText(SAMPLE_EN)}
                    className="min-h-[34px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Exemplo EN
                  </button>
                  {inputText && (
                    <button
                      type="button"
                      onClick={() => {
                        setInputText("");
                        setOutputText("");
                        setOutputViewMode("result");
                        setAfterAnalysis(null);
                        setAfterSanitize(null);
                        setErrorMsg(null);
                        setFallbackNotice(null);
                      }}
                      className="min-h-[34px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md text-[var(--text-muted)] hover:text-red-600 dark:hover:text-red-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-page)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setInputViewMode("edit")}
                    className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      inputViewMode === "edit"
                        ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputViewMode("xray")}
                    title="Inspeciona marcas invisíveis, homóglifos e clichês de IA diretamente no texto"
                    className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md font-medium transition-colors inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      inputViewMode === "xray"
                        ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span>Raio-X</span>
                    {liveSanitize.totalMarkersFound > 0 && (
                      <span className="px-1 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                        {liveSanitize.totalMarkersFound}
                      </span>
                    )}
                  </button>
                </div>

                {inputText.trim() && (
                  <span
                    className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded-md border tabular-nums ${getScoreTagClasses(
                      liveAnalysis.aiProbability
                    )}`}
                  >
                    {liveAnalysis.aiProbability}% IA ·{" "}
                    {getVerdictLabel(liveAnalysis.verdict)}
                  </span>
                )}
              </div>
            </div>

            {inputViewMode === "xray" ? (
              <XRayView segments={xraySegments} />
            ) : (
              <textarea
                aria-label="Texto original"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Cole aqui o texto para verificar, limpar marcas invisíveis ou humanizar — ou arraste um arquivo .txt, .md ou .docx..."
                rows={9}
                maxLength={50000}
                className="w-full min-h-[210px] sm:min-h-[285px] bg-transparent text-base sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none lg:resize-y leading-[1.7]"
              />
            )}

            <div className="pt-3.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                <span>{liveAnalysis.metrics.wordCount} palavras</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    liveSanitize.totalMarkersFound > 0
                      ? "text-[var(--accent)] font-medium"
                      : "text-emerald-700 dark:text-emerald-400"
                  }
                >
                  {liveSanitize.totalMarkersFound}{" "}
                  {liveSanitize.totalMarkersFound === 1 ? "marca" : "marcas"}
                </span>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleCleanOnly}
                  disabled={!inputText.trim() || isProcessing}
                  title="Remove apenas códigos invisíveis e pontuação típica de IA, mantendo suas palavras intactas"
                  className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 rounded-lg text-xs font-medium bg-[var(--bg-raised)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40 transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Limpar marcas
                </button>
                <button
                  type="button"
                  onClick={handleHumanize}
                  disabled={!inputText.trim() || isProcessing}
                  title={
                    provider === "local"
                      ? "Limpa marcas e aplica ajustes locais de tom e intensidade para deixar o texto mais natural"
                      : `Limpa marcas e reescreve usando ${activeProviderLabel}`
                  }
                  className="flex-1 sm:flex-none h-10 sm:h-9 px-4 rounded-lg text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow-2xs disabled:opacity-40 transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  {isProcessing ? "Processando..." : "Humanizar texto"}
                </button>
              </div>
            </div>
          </section>

          {/* Output Pane */}
          <section
            ref={outputSectionRef}
            className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-2xl p-4 sm:p-6 flex flex-col gap-3.5 sm:gap-4 shadow-[var(--shadow-card)] focus-within:border-[var(--border-strong)] transition-colors duration-150"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                02 · Resultado
              </span>
              <div className="flex items-center gap-2">
                {outputText.trim() && (
                  <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-page)] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setOutputViewMode("result")}
                      className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        outputViewMode === "result"
                          ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xs"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Resultado
                    </button>
                    <button
                      type="button"
                      onClick={() => setOutputViewMode("diff")}
                      title="Compara palavras removidas e adicionadas em relação ao texto original"
                      className={`min-h-[32px] sm:min-h-0 px-2.5 py-1 sm:py-0.5 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        outputViewMode === "diff"
                          ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xs"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Comparar
                    </button>
                  </div>
                )}

                {afterAnalysis ? (
                  <span
                    className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded-md border tabular-nums ${getScoreTagClasses(
                      afterAnalysis.aiProbability
                    )}`}
                  >
                    {afterAnalysis.aiProbability}% IA ·{" "}
                    {getVerdictLabel(afterAnalysis.verdict)}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Aguardando ação
                  </span>
                )}
              </div>
            </div>

            {outputViewMode === "diff" && outputText ? (
              <DiffView tokens={diffTokens} />
            ) : (
              <textarea
                aria-label="Texto resultante"
                value={outputText}
                onChange={(e) => {
                  setOutputText(e.target.value);
                  setAfterAnalysis(null);
                  setAfterSanitize(null);
                }}
                placeholder="Seu texto limpo, humanizado ou traduzido vai aparecer aqui, pronto para copiar ou baixar."
                rows={9}
                className="w-full min-h-[210px] sm:min-h-[285px] bg-transparent text-base sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none lg:resize-y leading-[1.7]"
              />
            )}

            <div className="pt-3.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              {afterAnalysis ? (
                <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>
                    IA:{" "}
                    <strong className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {liveAnalysis.aiProbability}% →{" "}
                      {afterAnalysis.aiProbability}%
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    {afterSanitize?.totalMarkersFound === 0
                      ? "0 marcas"
                      : `${afterSanitize?.totalMarkersFound ?? 0} restantes`}
                  </span>
                </div>
              ) : (
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Saída livre de marcas ocultas
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                {provider !== "local" ? (
                  <div className="flex flex-wrap items-center gap-1.5 flex-1 sm:flex-none">
                    <select
                      aria-label="Idioma de tradução"
                      value={targetLang}
                      onChange={(e) =>
                        setTargetLang(
                          e.target.value as TargetTranslationLanguage
                        )
                      }
                      disabled={
                        (!outputText.trim() && !inputText.trim()) ||
                        isTranslating ||
                        isProcessing
                      }
                      className="w-full sm:w-auto min-w-0 h-10 sm:h-9 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-2.5 text-base sm:text-xs text-[var(--text-primary)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {TRANSLATION_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleTranslate}
                      disabled={
                        (!outputText.trim() && !inputText.trim()) ||
                        isTranslating ||
                        isProcessing
                      }
                      title={
                        outputText.trim()
                          ? "Traduz o resultado atual para o idioma selecionado"
                          : "Traduz diretamente o texto de entrada para o idioma selecionado"
                      }
                      className="h-10 sm:h-9 px-3 rounded-lg text-xs font-medium bg-[var(--bg-raised)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40 transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {isTranslating && !isProcessing
                        ? "Traduzindo..."
                        : "Traduzir"}
                    </button>
                    <button
                      type="button"
                      onClick={handleHumanizeAndTranslate}
                      disabled={
                        !inputText.trim() || isTranslating || isProcessing
                      }
                      title="Humaniza o texto de entrada e traduz para o idioma selecionado em seguida"
                      className="h-10 sm:h-9 px-3 rounded-lg text-xs font-medium bg-[var(--bg-raised)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40 transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {isTranslating && isProcessing
                        ? "Processando..."
                        : "Humanizar + traduzir"}
                    </button>
                  </div>
                ) : (
                  (outputText.trim() || inputText.trim()) && (
                    <button
                      type="button"
                      onClick={() => setShowSettings(true)}
                      className="h-10 sm:h-9 px-3 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] border border-dashed border-[var(--border-hairline)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      Conectar IA para traduzir
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      outputText,
                      preserveMarkdown ? "pluma-resultado.md" : "pluma-resultado.txt"
                    )
                  }
                  disabled={!outputText}
                  title="Baixar resultado em arquivo"
                  className="h-10 sm:h-9 px-3 rounded-lg text-xs font-medium bg-[var(--bg-raised)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40 transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  Baixar
                </button>

                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!outputText}
                  className="h-10 sm:h-9 inline-flex items-center gap-2 px-3.5 rounded-lg text-xs font-medium bg-[var(--text-primary)] text-[var(--bg-page)] hover:opacity-90 disabled:opacity-40 transition-[colors,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  {copied ? (
                    <>
                      <svg
                        className="w-4 h-4 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <svg
                        className="w-4 h-4 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect
                          width="14"
                          height="14"
                          x="8"
                          y="8"
                          rx="2"
                          ry="2"
                        />
                        <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                      </svg>
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Friendly Diagnostic & Collapsible Technical Details */}
        {inputText.trim() && (
          <DiagnosticPanel
            analysis={liveAnalysis}
            sanitize={liveSanitize}
            onApplyPatternFix={handleApplyPatternFix}
          />
        )}
      </main>

      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-card)]/60 mt-auto pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <span className="font-serif font-semibold text-sm text-[var(--text-primary)]">
              Pluma
            </span>
            <span aria-hidden="true">·</span>
            <span>Detector, limpador de marcas invisíveis e humanizador</span>
          </div>
          <span className="font-mono text-[11px]">
            Análise e limpeza executadas localmente no dispositivo
          </span>
        </div>
      </footer>
    </div>
  );
}
