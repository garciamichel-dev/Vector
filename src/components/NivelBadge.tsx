import { AlertCircle, AlertTriangle, Check, Eye } from "lucide-react";
import React from "react";
import { SEMAFORO } from "../config/semaforo";
import type { Nivel } from "../data/types";
import { useI18n } from "../i18n";

interface NivelIconProps {
  nivel: Nivel;
  className?: string;
}

export const NivelIcon: React.FC<NivelIconProps> = ({ nivel, className = "w-4 h-4" }) => {
  switch (nivel) {
    case "verde":
      return <Check className={className} aria-hidden="true" />;
    case "amarillo":
      return <Eye className={className} aria-hidden="true" />;
    case "naranja":
      return <AlertCircle className={className} aria-hidden="true" />;
    case "rojo":
      return <AlertTriangle className={className} aria-hidden="true" />;
  }
};

interface NivelBadgeProps {
  nivel: Nivel;
  size?: "sm" | "md" | "lg";
  short?: boolean;
  irv?: number;
}

/** Muestra el nivel de riesgo siempre con color + icono + texto accesible. */
export const NivelBadge: React.FC<NivelBadgeProps> = ({
  nivel,
  size = "md",
  short = false,
  irv,
}) => {
  const { t } = useI18n();
  const cfg = SEMAFORO[nivel];
  const label = t(short ? cfg.shortLabelKey : cfg.labelKey);

  if (size === "lg") {
    return (
      <div
        className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border font-semibold ${
          nivel === "rojo" ? "vigi-pulse-red" : ""
        }`}
        style={{
          backgroundColor: cfg.bgSoft,
          borderColor: cfg.color,
          color: cfg.textColor,
        }}
      >
        <span
          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
          style={{ backgroundColor: cfg.color, color: cfg.badgeTextColor }}
        >
          <NivelIcon nivel={nivel} className="w-4 h-4" />
        </span>
        <span className="text-sm sm:text-base font-bold whitespace-nowrap">{label}</span>
        {typeof irv === "number" && (
          <span className="ml-1 font-mono text-sm font-bold tabular-nums opacity-90">
            · {irv}
          </span>
        )}
      </div>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-lg font-semibold whitespace-nowrap border"
      style={{
        backgroundColor: cfg.bgSoft,
        borderColor: `${cfg.color}66`,
        color: cfg.textColor,
        padding: size === "sm" ? "2px 8px" : "4px 10px",
        fontSize: size === "sm" ? "12px" : "13px",
      }}
    >
      <NivelIcon nivel={nivel} className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"} />
      <span>{label}</span>
      {typeof irv === "number" && (
        <span className="font-mono tabular-nums font-bold">({irv})</span>
      )}
    </span>
  );
};
