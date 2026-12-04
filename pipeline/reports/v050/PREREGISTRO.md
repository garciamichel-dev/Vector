# VigiVector 0.5 — Pre-registro (protocolo, sin ejecutar)

Fijado el 2026-12-04 (UTC 20:05) sobre el commit `b58fa63` de `feat/v0.4-plan-mejoras`. **No cambia la
producción.** Ningún análisis de este protocolo se ha corrido. Cambios posteriores, solo en "Desviaciones".

## 1. Datos

- Desarrollo: datos procesados del repositorio con huella SHA-256 `e82608a777e5cf52`
  (`v030/datos.huella_datos()`; casos DGE con corte 2026-12-02).
- Evaluación confirmatoria: la base disponible cuando 2026 esté completo (ver §3). Su huella se registrará en el
  reporte; las variables de casos de 2026 se reconstruyen tal como se conocían en cada semana (cortes DGE).
- Definición de brote, variables, hiperparámetros, regla de confirmación del naranja y particiones con embargo:
  las de la versión 0.4 en producción (`modelo.py`, `v030/evaluacion.particion`), sin cambios.

## 2. Hipótesis (exactamente dos)

### H1 — Retirar la corrección de retraso actual
Comparar las variables de casos **tal como las publica la DGE en cada corte** (`asof`) con la **corrección de
producción** (`tiempo_real`). Motivo: en la 0.4 la corrección empeoró el desempeño en desarrollo (ΔMCC −0.018,
IC 95 % −0.027 a −0.010) y no mejoró en 2025–2026 (−0.008, −0.022 a +0.004); `asof` es además más simple.

- Medida principal: MCC de la regla de producción (naranja confirmado o rojo) a +14 días.
- Secundarias: PR-AUC (puntuación del modelo), sensibilidad, precisión y anticipación de 14–21 días.
- **Se adopta `asof` (no inferioridad) si:** (a) en desarrollo la media por año de ΔMCC (`asof` − `tiempo_real`) es
  ≥ 0 y la de ΔPR-AUC es ≥ −0.005; y (b) en 2026, el IC 95 % de ΔMCC (bootstrap pareado de municipios, 1000
  réplicas) tiene límite inferior > −0.01.

### H2 — Calibración de Platt frente a isotónica, orientada a la utilidad
Motivo: en la 0.4 ninguna calibración redujo el ECE en 2025 y 2026 a la vez, pero la isotónica crea empates que
bajan la PR-AUC calculada sobre la probabilidad (2025: 0.248 frente a 0.282 con Platt) y, en el análisis de curvas
de decisión, el beneficio neto de M0.2 dejó de ser positivo desde pt = 0.15 en 2026 y fue negativo desde
pt = 0.17 en los pliegues de desarrollo 2022–2024.

- Medida principal: beneficio neto medio en pt ∈ [0.05, 0.20] (paso 0.01) a +14 días,
  BN(pt) = VP/n − FP/n · pt/(1 − pt), con alerta = probabilidad calibrada ≥ pt.
- Secundarias: PR-AUC sobre la probabilidad calibrada, ECE (10 contenedores de igual tamaño), Brier.
- **Se adopta Platt si:** (a) en desarrollo la media por año de ΔBN̄ (Platt − isotónica) es > 0; (b) en 2026 el
  IC 95 % de ΔBN̄ (bootstrap pareado de municipios) tiene límite inferior > 0; y (c) el ECE de 2026 no empeora más
  de 0.002. La calibración solo cambia la probabilidad publicada y su uso en curvas de decisión; el IRV y la
  regla del semáforo no cambian.

## 3. Partición temporal (estricta)

| Uso | Años | Nota |
|---|---|---|
| Desarrollo / análisis | Y = 2022, 2023, 2024, **2025** | 2025 ya se consultó en la 0.3 y la 0.4: **no** se usa como prueba confirmatoria |
| Evaluación confirmatoria única | **2026 completo** | Cuando todas sus ventanas terminen ≥ 7 semanas antes del último dato (previsto: finales de febrero de 2027). Se corre una sola vez |
| Validación en vivo | **2027** | Registro prospectivo (pronósticos archivados antes del resultado, desde el 2 de diciembre de 2026), con ambas variantes en modo sombra |

En cada pliegue: entrenamiento ≤ Y−2, calibración Y−1, evaluación Y; para 2026: entrenamiento ≤ 2024,
calibración 2025.

## 4. Reglas generales

- Semilla 20250303; mismas filas en las variantes comparadas; se reportan todos los resultados.
- Si H1 y H2 se adoptan, se aplican por separado (cada una con su propio cambio y su nota en Conóceme).
- Nada de este protocolo modifica la producción antes de la evaluación confirmatoria de 2026.

## Desviaciones
(ninguna)
