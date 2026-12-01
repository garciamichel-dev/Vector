import { setWorkerUrl } from "maplibre-gl";
import workerCode from "maplibre-gl/dist/maplibre-gl-worker.mjs?raw";
import workerUrlFallback from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

function crearWorkerUrl(): string {
  try {
    if (
      typeof Blob !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      const cleanCode = workerCode
        .replace(/\/\/# sourceMappingURL=.*$/gm, "")
        .replace(/export\s*\{[a-zA-Z0-9_$]+\s+as\s+default\}\s*;?\s*$/, "");
      const blob = new Blob([cleanCode], { type: "text/javascript" });
      return URL.createObjectURL(blob);
    }
  } catch {
    // Fallback to Vite URL asset if Blob URL creation fails
  }
  return workerUrlFallback;
}

setWorkerUrl(crearWorkerUrl());
