"use client";

import React from "react";
import { XRaySegment } from "@/lib/textDiff";

interface XRayViewProps {
  segments: XRaySegment[];
}

export function XRayView({ segments }: XRayViewProps) {
  if (segments.length === 0) {
    return (
      <div className="min-h-[286px] text-[15px] text-[var(--text-muted)] leading-[1.7]">
        Cole um texto para inspecionar marcas invisíveis e clichês de IA.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)] pb-2 border-b border-[var(--border-hairline)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-rose-500" />
          Código oculto / homóglifo
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          Tipografia de IA
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="underline decoration-amber-500/80 decoration-wavy underline-offset-2 font-medium text-[var(--text-secondary)]">
            ab
          </span>
          Clichê detectado
        </span>
      </div>

      <div className="min-h-[210px] sm:min-h-[252px] lg:max-h-[380px] lg:overflow-y-auto text-base sm:text-[15px] text-[var(--text-primary)] leading-[1.7] whitespace-pre-wrap break-words pr-1">
        {segments.map((seg, idx) => {
          if (seg.type === "marker") {
            const isTypo = seg.category === "typographic-ai";
            return (
              <span
                key={idx}
                title={seg.description}
                className={`inline-flex items-center mx-0.5 px-1.5 py-0 rounded text-[11px] font-mono font-medium border align-baseline select-all cursor-help ${
                  isTypo
                    ? "bg-amber-500/12 text-amber-800 border-amber-500/30 dark:text-amber-300"
                    : "bg-rose-500/12 text-rose-700 border-rose-500/30 dark:text-rose-300"
                }`}
              >
                [{seg.label}]
              </span>
            );
          }

          if (seg.type === "cliche") {
            return (
              <mark
                key={idx}
                title={seg.description}
                className="bg-amber-400/18 text-[var(--text-primary)] underline decoration-amber-500/80 decoration-wavy underline-offset-3 rounded px-0.5 cursor-help"
              >
                {seg.text}
              </mark>
            );
          }

          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        })}
      </div>
    </div>
  );
}
