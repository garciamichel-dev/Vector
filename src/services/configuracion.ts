/**
 * Configuración de la plataforma editable desde /administracion.
 *
 *   config/publico     (lectura pública)   aviso en el mapa, aviso legal, contacto e instituciones
 *   config/operacion   (administradores)   avisos, boletín y señal de campo (incluye correos extra)
 *   config/municipios  (usuarios aprobados) puntos de salida de brigadas y contacto municipal
 *   config/traduccion  (lectura pública)   textos en maya revisados
 *
 * El pipeline lee config/operacion cada corrida (cuenta de servicio) y aplica los cambios.
 */
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { registrarAuditoria } from "./usuarios";

export interface ConfigPublica {
  aviso_mapa?: { activo: boolean; texto: string; nivel: "info" | "importante"; hasta?: string };
  aviso_legal?: string;
  contacto?: { correo?: string; telefono?: string; responsable?: string };
  instituciones?: { nombre: string; url?: string; logo?: string }[];
}

export interface PuntoSalida {
  id: string;
  nombre: string;
  lat: number;
  lng: number;
}

export interface ConfigOperacion {
  avisos?: {
    nivel_minimo: "naranja" | "rojo";
    correo: boolean;
    push: boolean;
    whatsapp: boolean;
    correos_extra: string[];
    pausados: boolean;
  };
  boletin?: {
    activo: boolean;
    dia: number; // 0 = lunes … 6 = domingo
    hora: number; // 0–23, hora de Mérida
    mostrar_sitio: boolean;
    introduccion: string;
    correos_extra: string[];
  };
  campo?: {
    indice_casa_nivel_1: number;
    indice_casa_nivel_2: number;
    ajuste_nivel_1: number;
    ajuste_nivel_2: number;
    ovitrampas_positivas: number;
    reportes_por_10mil_por_punto: number;
    ajuste_reportes_max: number;
    ajuste_total_max: number;
  };
}

export type ConfigMunicipios = Record<string, { puntos_salida?: PuntoSalida[]; responsable?: string; correo?: string; telefono?: string }>;

export const OPERACION_PREDETERMINADA: Required<ConfigOperacion> = {
  avisos: { nivel_minimo: "naranja", correo: true, push: true, whatsapp: false, correos_extra: [], pausados: false },
  boletin: { activo: true, dia: 4, hora: 8, mostrar_sitio: false, introduccion: "", correos_extra: [] },
  campo: {
    indice_casa_nivel_1: 5, indice_casa_nivel_2: 10, ajuste_nivel_1: 5, ajuste_nivel_2: 10,
    ovitrampas_positivas: 0.5, reportes_por_10mil_por_punto: 2, ajuste_reportes_max: 5, ajuste_total_max: 10,
  },
};

async function leer<T>(id: string): Promise<T | null> {
  try {
    const d = await getDoc(doc(db, "config", id));
    return d.exists() ? (d.data() as T) : null;
  } catch {
    return null;
  }
}

/** Guarda el documento completo (reemplaza al anterior, así lo que se borra en el panel se borra de verdad). */
async function guardar(id: string, datos: object, resumen: string): Promise<void> {
  try {
    await setDoc(doc(db, "config", id), { ...datos, actualizado_en: serverTimestamp() });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `config/${id}`);
  }
  await registrarAuditoria(`config_${id}`, resumen, datos);
}

export const leerConfigPublica = () => leer<ConfigPublica>("publico");
export const guardarConfigPublica = (c: ConfigPublica, resumen: string) => guardar("publico", c, resumen);
export const leerConfigOperacion = () => leer<ConfigOperacion>("operacion");
export const guardarConfigOperacion = (c: ConfigOperacion, resumen: string) => guardar("operacion", c, resumen);
export async function leerConfigMunicipios(): Promise<ConfigMunicipios> {
  return (await leer<{ municipios?: ConfigMunicipios }>("municipios"))?.municipios ?? {};
}
export const guardarConfigMunicipios = (m: ConfigMunicipios, resumen: string) => guardar("municipios", { municipios: m }, resumen);

/** Textos en maya revisados: se guardan como JSON (las claves llevan puntos, p. ej. "nav.mapa"). */
export async function leerTraduccion(): Promise<Record<string, string>> {
  const d = await leer<{ textos_json?: string }>("traduccion");
  try {
    const x = JSON.parse(d?.textos_json ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  } catch {
    return {};
  }
}
export async function guardarTraduccion(textos: Record<string, string>, archivo: string): Promise<void> {
  try {
    await setDoc(doc(db, "config", "traduccion"), {
      textos_json: JSON.stringify(textos),
      archivo: archivo.slice(0, 200),
      total: Object.keys(textos).length,
      actualizado_en: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "config/traduccion");
  }
  await registrarAuditoria("config_traduccion", archivo, `${Object.keys(textos).length} textos`);
}
