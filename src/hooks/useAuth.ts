import { onAuthStateChanged, type User } from "firebase/auth";
import { useEffect, useState } from "react";
import type { UsuarioPerfil } from "../data/types";
import { auth, ensureUsuarioPerfil } from "../services/firebase";

export interface AuthState {
  user: User | null;
  perfil: UsuarioPerfil | null;
  loading: boolean;
  /** Cuenta aprobada por un administrador. */
  aprobado: boolean;
  esMunicipalOAdmin: boolean;
  esAdmin: boolean;
  /** Puede registrar ovitrampas, encuestas y acciones (municipal, admin o brigadista). */
  puedeRegistrarCampo: boolean;
  /** Puede ver el Tablero (cualquier rol aprobado distinto de ciudadano). */
  puedeConsultar: boolean;
  rol: UsuarioPerfil["rol"];
  /** Vuelve a leer el perfil (tras enviar la solicitud o verificar el correo). */
  recargar: () => Promise<void>;
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [perfil, setPerfil] = useState<UsuarioPerfil | null>(null);
  const [loading, setLoading] = useState(true);

  const recargar = async () => {
    if (!auth.currentUser) return;
    setPerfil(await ensureUsuarioPerfil(auth.currentUser));
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setPerfil(null);
        setLoading(false);
        return;
      }
      try {
        const p = await ensureUsuarioPerfil(currentUser);
        setPerfil(p);
      } catch (err) {
        console.error("Error cargando perfil de usuario:", err);
        setPerfil(null);
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const rol = perfil?.rol ?? "ciudadano";
  const aprobado = !!perfil && perfil.estado === "aprobado" && rol !== "ciudadano";
  return {
    user,
    perfil,
    loading,
    aprobado,
    rol,
    esMunicipalOAdmin: aprobado && (rol === "municipio" || rol === "admin"),
    esAdmin: aprobado && rol === "admin",
    puedeRegistrarCampo: aprobado && (rol === "municipio" || rol === "admin" || rol === "brigadista"),
    puedeConsultar: aprobado,
    recargar,
  };
}
