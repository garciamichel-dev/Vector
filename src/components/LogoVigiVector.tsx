import React from "react";

interface LogoProps {
  compact?: boolean;
}

/** Logotipo VigiVector: pin/escudo con mosquito estilizado en #0E5A6B. */
export const LogoVigiVector: React.FC<LogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width="34"
        height="34"
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M32 4C18.745 4 8 14.745 8 28C8 44.5 29.2 58.6 31.1 59.8C31.65 60.15 32.35 60.15 32.9 59.8C34.8 58.6 56 44.5 56 28C56 14.745 45.255 4 32 4Z"
          fill="#0E5A6B"
        />
        <circle cx="32" cy="27" r="14" fill="#FFFFFF" />
        <g stroke="#0E5A6B" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="32" cy="29.5" rx="2.3" ry="5" fill="#0E5A6B" />
          <circle cx="32" cy="22" r="2" fill="#0E5A6B" />
          <path d="M32 20V16.5" />
          <path d="M29.5 26C24 21 20.5 22.5 21.8 25.8C23 28.5 27 28 29.5 27.2" fill="#0E5A6B" fillOpacity="0.18" />
          <path d="M34.5 26C40 21 43.5 22.5 42.2 25.8C41 28.5 37 28 34.5 27.2" fill="#0E5A6B" fillOpacity="0.18" />
          <path d="M30 28.5L24.5 33L23 36.5" />
          <path d="M34 28.5L39.5 33L41 36.5" />
        </g>
      </svg>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Vigi<span className="text-[#0E5A6B]">Vector</span>
        </span>
      )}
    </div>
  );
};
