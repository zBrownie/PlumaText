import React from "react";

interface BrandLogoProps {
  showTagline?: boolean;
  size?: "sm" | "md";
}

export function PlumaMark({ className = "w-8 h-8" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="11" fill="var(--accent)" />
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="10.25"
        stroke="white"
        strokeOpacity="0.18"
        strokeWidth="1.5"
      />
      {/* Stylized quill / nib */}
      <path
        d="M28.5 10.5C23.2 10.8 18.2 13.4 15.1 17.9C13.1 20.8 12.1 24.1 11.8 27.6L11.5 29.5L13.4 29.2C16.9 28.9 20.2 27.9 23.1 25.9C27.6 22.8 30.2 17.8 30.5 12.5C30.6 11.3 29.7 10.4 28.5 10.5Z"
        fill="#FDFBF7"
      />
      {/* Central rib & nib slit */}
      <path
        d="M11.7 29.3L22.5 18.5"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="23.6" cy="17.4" r="1.4" fill="var(--accent)" />
      {/* Subtle humanize stroke at base */}
      <path
        d="M10.5 31.5H20.5"
        stroke="#FDFBF7"
        strokeOpacity="0.75"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandLogo({
  showTagline = true,
  size = "md",
}: BrandLogoProps) {
  const iconSize = size === "sm" ? "w-7 h-7" : "w-8 h-8";

  return (
    <div className="flex items-center gap-3 select-none">
      <PlumaMark className={`${iconSize} shrink-0 shadow-xs`} />
      <div className="flex items-baseline gap-2.5">
        <span className="font-serif font-semibold tracking-tight text-xl text-[var(--text-primary)] leading-none">
          Pluma
        </span>
        {showTagline && (
          <span className="hidden md:inline text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] border-l border-[var(--border-hairline)] pl-2.5">
            Estúdio editorial
          </span>
        )}
      </div>
    </div>
  );
}
