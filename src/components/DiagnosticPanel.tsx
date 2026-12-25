"use client";

import React, { useState } from "react";
import { DetectionResult, getVerdictLabel } from "@/lib/detector";
import { MarkerCategory, SanitizeResult } from "@/lib/sanitizer";

interface DiagnosticPanelProps {
  analysis: DetectionResult;
  sanitize: SanitizeResult;
  onApplyPatternFix?: (phrase: string) => void;
}

const CATEGORY_LABELS: Record<MarkerCategory, string> = {
  "zero-width": "Caractere invisível",
  "bidi-control": "Controle de direção",
  "variation-tag": "Tag oculta",
  "special-whitespace": "Espaço especial",
  "typographic-ai": "Pontuação de IA",
  homoglyph: "Letra disfarçada",
};

const RISK_LABELS: Record<SanitizeResult["riskLevel"], string> = {
  clean: "Limpo",
  low: "Baixo",
  medium: "Médio",
  high: "Alto",
};

const SEVERITY_LABELS: Record<"low" | "medium" | "high", string> = {
  low: "Leve",
  medium: "Moderado",
  high: "Forte",
};

function getScoreBarColor(aiProbability: number): string {
  if (aiProbability >= 62) return "bg-red-600 dark:bg-red-500";
  if (aiProbability >= 36) return "bg-amber-600 dark:bg-amber-500";
  return "bg-emerald-600 dark:bg-emerald-500";
}

export function DiagnosticPanel({
  analysis,
  sanitize,
  onApplyPatternFix,
}: DiagnosticPanelProps) {
  const [showTechnical, setShowTechnical] = useState(false);

  return (
    <section className="bg-[var(--bg-card)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 space-y-5 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
          Diagnóstico editorial
        </span>
        <button
          type="button"
          onClick={() => setShowTechnical((v) => !v)}
          aria-expanded={showTechnical}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-md px-2 py-1"
        >
          <span>
            {showTechnical ? "Ocultar métricas técnicas" : "Ver métricas técnicas"}
          </span>
          <svg
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              showTechnical ? "rotate-180" : ""
            }`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>

      {/* Resumo amigável */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Card 1: Marcas invisíveis e formatação */}
        <div className="bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[var(--text-secondary)] font-medium">
              Marcas ocultas &amp; pontuação
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-secondary)]">
              Risco:{" "}
              <strong className="font-semibold text-[var(--text-primary)]">
                {RISK_LABELS[sanitize.riskLevel]}
              </strong>
            </span>
          </div>

          {sanitize.totalMarkersFound === 0 ? (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
              Nenhuma marca invisível ou pontuação típica de IA detectada.
            </p>
          ) : (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Encontramos{" "}
              <strong className="font-mono font-semibold text-[var(--accent)] tabular-nums">
                {sanitize.totalMarkersFound}
              </strong>{" "}
              {sanitize.totalMarkersFound === 1 ? "marca" : "marcas"} (
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {sanitize.hiddenMarkersFound}
              </span>{" "}
              {sanitize.hiddenMarkersFound === 1
                ? "código invisível"
                : "códigos invisíveis"}{" "}
              e{" "}
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {sanitize.typographicMarkersFound}
              </span>{" "}
              {sanitize.typographicMarkersFound === 1
                ? "sinal tipográfico"
                : "sinais tipográficos"}
              ). Use <strong className="text-[var(--text-primary)]">Limpar marcas</strong> para remover sem alterar palavras.
            </p>
          )}
        </div>

        {/* Card 2: Aparência de IA */}
        <div className="bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="text-[var(--text-secondary)] font-medium">
              Sinal estatístico de IA
            </span>
            <span className="font-mono font-semibold text-[var(--text-primary)]">
              {analysis.aiProbability}% · {getVerdictLabel(analysis.verdict)}
            </span>
          </div>
          <div className="h-2 bg-[var(--bg-raised)] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${getScoreBarColor(
                analysis.aiProbability
              )}`}
              style={{ width: `${analysis.aiProbability}%` }}
            />
          </div>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            {analysis.summary}
          </p>
        </div>
      </div>

      {/* Expressões que lembram IA (resumo direto) */}
      {analysis.flaggedPatterns.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Expressões denunciadoras ({analysis.flaggedPatterns.length})
            </span>
            {onApplyPatternFix && (
              <span className="text-[11px] text-[var(--text-muted)]">
                Clique em um padrão para suavizar no texto
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {analysis.flaggedPatterns.map((p, idx) =>
              onApplyPatternFix ? (
                <button
                  key={`${p.phrase}-${idx}`}
                  type="button"
                  onClick={() => onApplyPatternFix(p.phrase)}
                  title={`${p.reason} · Clique para suavizar no texto`}
                  className="group max-w-full flex-wrap inline-flex items-center gap-2 bg-[var(--bg-page)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/50 rounded-lg px-2.5 py-1.5 text-xs transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span className="font-medium text-[var(--text-primary)] break-words">
                    {p.phrase}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                    {p.count}×
                  </span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-secondary)]">
                    {SEVERITY_LABELS[p.severity]}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--accent)] opacity-0 group-hover:opacity-100 transition-opacity">
                    Suavizar
                  </span>
                </button>
              ) : (
                <div
                  key={`${p.phrase}-${idx}`}
                  title={p.reason}
                  className="max-w-full flex-wrap inline-flex items-center gap-2 bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-[var(--text-primary)] break-words">
                    {p.phrase}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                    {p.count}×
                  </span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-secondary)]">
                    {SEVERITY_LABELS[p.severity]}
                  </span>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Detalhes técnicos (recolhidos por padrão) */}
      {showTechnical && (
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center tabular-nums">
            <div className="bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Variação nas frases
              </div>
              <div className="text-base font-medium mt-1">
                {analysis.metrics.burstinessScore}%
              </div>
            </div>
            <div className="bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Variedade de palavras
              </div>
              <div className="text-base font-medium mt-1">
                {analysis.metrics.lexicalDiversityScore}%
              </div>
            </div>
            <div className="bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Expressões de IA
              </div>
              <div className="text-base font-medium mt-1 text-[var(--accent)]">
                {analysis.metrics.clicheScore}%
              </div>
            </div>
            <div className="bg-[var(--bg-page)] border border-[var(--border-hairline)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Média por frase
              </div>
              <div className="text-base font-medium mt-1">
                {analysis.metrics.avgSentenceLength} palavras
              </div>
            </div>
          </div>

          {sanitize.findings.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2 pr-4 font-medium">Código</th>
                    <th className="py-2 pr-4 font-medium">Caractere</th>
                    <th className="py-2 pr-4 font-medium">Tipo</th>
                    <th className="py-2 pr-4 font-medium text-right">Qtd</th>
                    <th className="py-2 pl-4 font-medium">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {sanitize.findings.map((f) => (
                    <tr
                      key={f.id}
                      className="hover:bg-[var(--bg-page)] transition-colors duration-150"
                    >
                      <td className="py-2.5 pr-4">
                        <span className="font-mono px-1.5 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--accent)]">
                          {f.codePoint}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                        {f.name}
                      </td>
                      <td className="py-2.5 pr-4 text-[var(--text-secondary)]">
                        {CATEGORY_LABELS[f.category]}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">
                        {f.count}x
                      </td>
                      <td className="py-2.5 pl-4 text-[var(--text-secondary)]">
                        {f.action === "removed"
                          ? "Removido"
                          : `Substituído (${f.replacement || "espaço"})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
