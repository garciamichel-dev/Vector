import { onAuthStateChanged, type User } from "firebase/auth";
import { useEffect, useState } from "react";
import type { UsuarioPerfil } from "../data/types";
import { auth, ensureUsuarioPerfil } from "../services/firebase";

export interface AuthState {
  user: User | null;
  perfil: UsuarioPerfil | null;
  loading: boolean;
  esMunicipalOAdmin: boolean;
  esAdmin: boolean;
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [perfil, setPerfil] = useState<UsuarioPerfil | null>(null);
  const [loading, setLoading] = useState(true);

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
  return {
    user,
    perfil,
    loading,
    esMunicipalOAdmin: rol === "municipio" || rol === "admin",
    esAdmin: rol === "admin",
  };
}
