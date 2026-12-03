import { AYUDAS } from "../config/ayudas";
import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { traducirEstatico } from "../i18n";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let msg = error.message || traducirEstatico("app.errorBoundaryFallback");
    try {
      const parsed = JSON.parse(msg) as { error?: string };
      if (parsed && typeof parsed.error === "string") {
        msg = parsed.error;
      }
    } catch {
      // Mensaje plano
    }
    return { hasError: true, message: msg };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 shadow-sm text-center">
            <div className="mx-auto w-12 h-12 rounded-xl bg-rose-50 text-[#D7263D] flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 mb-2">
              {traducirEstatico("app.errorBoundaryTitulo")}
            </h2>
            <p className="text-sm text-slate-700 mb-5 break-words">{this.state.message}</p>
            <button data-ayuda={AYUDAS["general.recargar"][0]}
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold hover:bg-[#0b4856] transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              {traducirEstatico("app.errorBoundaryRecargar")}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
