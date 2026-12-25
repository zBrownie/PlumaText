"use client";

import React from "react";
import { WordDiffToken } from "@/lib/textDiff";

interface DiffViewProps {
  tokens: WordDiffToken[];
}

export function DiffView({ tokens }: DiffViewProps) {
  if (tokens.length === 0) {
    return (
      <div className="min-h-[264px] text-sm text-[var(--text-muted)] leading-relaxed">
        Nenhuma diferença para exibir.
      </div>
    );
  }

  return (
    <div className="min-h-[264px] max-h-[360px] overflow-y-auto text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap break-words">
      {tokens.map((token, idx) => {
        if (token.type === "removed") {
          return (
            <del
              key={idx}
              className="bg-red-500/15 text-red-700 dark:text-red-300 line-through decoration-red-500/70 rounded px-0.5"
            >
              {token.value}
            </del>
          );
        }

        if (token.type === "added") {
          return (
            <ins
              key={idx}
              className="bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 no-underline rounded px-0.5 font-medium"
            >
              {token.value}
            </ins>
          );
        }

        return <React.Fragment key={idx}>{token.value}</React.Fragment>;
      })}
    </div>
  );
}
