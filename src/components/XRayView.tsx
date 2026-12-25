"use client";

import React from "react";
import { XRaySegment } from "@/lib/textDiff";

interface XRayViewProps {
  segments: XRaySegment[];
}

export function XRayView({ segments }: XRayViewProps) {
  if (segments.length === 0) {
    return (
      <div className="min-h-[264px] text-sm text-[var(--text-muted)] leading-relaxed">
        Cole um texto para inspecionar marcas invisíveis e clichês de IA.
      </div>
    );
  }

  return (
    <div className="min-h-[264px] max-h-[360px] overflow-y-auto text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap break-words">
      {segments.map((seg, idx) => {
        if (seg.type === "marker") {
          const isTypo = seg.category === "typographic-ai";
          return (
            <span
              key={idx}
              title={seg.description}
              className={`inline-flex items-center mx-0.5 px-1 py-0 rounded text-[11px] font-mono font-medium border align-baseline select-all cursor-help ${
                isTypo
                  ? "bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-300"
                  : "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300"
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
              className="bg-amber-400/20 text-[var(--text-primary)] underline decoration-amber-500/70 decoration-wavy underline-offset-2 rounded px-0.5 cursor-help"
            >
              {seg.text}
            </mark>
          );
        }

        return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
      })}
    </div>
  );
}
