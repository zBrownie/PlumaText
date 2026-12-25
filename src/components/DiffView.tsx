"use client";

import React from "react";
import { WordDiffToken } from "@/lib/textDiff";

interface DiffViewProps {
  tokens: WordDiffToken[];
}

export function DiffView({ tokens }: DiffViewProps) {
  if (tokens.length === 0) {
    return (
      <div className="min-h-[286px] text-[15px] text-[var(--text-muted)] leading-[1.7]">
        Nenhuma diferença para exibir.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)] pb-2 border-b border-[var(--border-hairline)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-red-500" />
          Removido
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          Adicionado
        </span>
      </div>

      <div className="min-h-[210px] sm:min-h-[252px] lg:max-h-[380px] lg:overflow-y-auto text-base sm:text-[15px] text-[var(--text-primary)] leading-[1.7] whitespace-pre-wrap break-words pr-1">
        {tokens.map((token, idx) => {
          if (token.type === "removed") {
            return (
              <del
                key={idx}
                className="bg-red-500/12 text-red-700 dark:text-red-300 line-through decoration-red-500/70 rounded px-0.5"
              >
                {token.value}
              </del>
            );
          }

          if (token.type === "added") {
            return (
              <ins
                key={idx}
                className="bg-emerald-500/14 text-emerald-800 dark:text-emerald-300 no-underline rounded px-0.5 font-medium"
              >
                {token.value}
              </ins>
            );
          }

          return <React.Fragment key={idx}>{token.value}</React.Fragment>;
        })}
      </div>
    </div>
  );
}
