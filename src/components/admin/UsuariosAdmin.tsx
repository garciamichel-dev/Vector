import { Ban, Check, ChevronDown, ChevronUp, Download, RotateCcw, Search, Trash2, UserPlus, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { EstadoUsuario, RolUsuario, UsuarioPerfil } from "../../data/types";
import { actualizarUsuario, crearUsuarioDirecto, esProtegido, listarTodosLosUsuarios, usuariosACsv } from "../../services/usuarios";
import { NOMBRES_ROL } from "../SolicitudAcceso";
import {
  BotonGuardar, Campo, Cargando, descargarArchivo, estiloCampo, formatoFecha, intentar, Mensaje, nombreMunicipio,
  SelectorMunicipios, Tarjeta, useMunicipios, useTx, type Aviso,
} from "./ui";

type RolAcceso = Exclude<RolUsuario, "ciudadano">;
const ROLES: RolAcceso[] = ["admin", "municipio", "brigadista", "consulta"];

const ESTADOS: Record<EstadoUsuario, { es: string; en: string; color: string }> = {
  pendiente: { es: "Pendiente", en: "Pending", color: "bg-amber-100 text-amber-900 border-amber-300" },
  aprobado: { es: "Aprobado", en: "Approved", color: "bg-emerald-100 text-emerald-900 border-emerald-300" },
  rechazado: { es: "Rechazado", en: "Rejected", color: "bg-rose-100 text-rose-900 border-rose-300" },
  suspendido: { es: "Suspendido", en: "Suspended", color: "bg-orange-100 text-orange-900 border-orange-300" },
  eliminado: { es: "Desactivado", en: "Deactivated", color: "bg-slate-200 text-slate-700 border-slate-300" },
  sin_solicitud: { es: "Sin solicitud", en: "No request", color: "bg-slate-100 text-slate-700 border-slate-300" },
};

const necesitaMunicipios = (r: RolUsuario) => r === "municipio" || r === "brigadista";

export const UsuariosAdmin: React.FC<{ onPendientes?: (n: number) => void }> = ({ onPendientes }) => {
  const tx = useTx();
  const municipios = useMunicipios();
  const nombres = useMemo(() => new Map(municipios.map((m) => [m.id, nombreMunicipio(m)])), [municipios]);
  const [lista, setLista] = useState<UsuarioPerfil[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<EstadoUsuario | "todos">("todos");
  const [filtroRol, setFiltroRol] = useState<RolUsuario | "todos">("todos");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const l = await listarTodosLosUsuarios();
      setLista(l);
      onPendientes?.(l.filter((u) => u.estado === "pendiente").length);
    } catch {
      setError(tx("No se pudo leer la lista de usuarios.", "Could not read the user list."));
      setLista([]);
    }
  }, [onPendientes, tx]);

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conteo = useMemo(() => {
    const c: Partial<Record<EstadoUsuario, number>> = {};
    for (const u of lista ?? []) c[u.estado ?? "sin_solicitud"] = (c[u.estado ?? "sin_solicitud"] ?? 0) + 1;
    return c;
  }, [lista]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (lista ?? [])
      .filter((u) => filtroEstado === "todos" || (u.estado ?? "sin_solicitud") === filtroEstado)
      .filter((u) => filtroRol === "todos" || u.rol === filtroRol)
      .filter((u) => !q || [u.nombre, u.email, u.institucion, u.cargo, u.telefono].some((x) => (x ?? "").toLowerCase().includes(q)))
      .sort((a, b) => {
        const pa = a.estado === "pendiente" ? 0 : 1;
        const pb = b.estado === "pendiente" ? 0 : 1;
        return pa - pb || (b.solicitado_en ?? b.creado_en).localeCompare(a.solicitado_en ?? a.creado_en);
      });
  }, [lista, busqueda, filtroEstado, filtroRol]);

  const reemplazar = (u: UsuarioPerfil) => {
    setLista((prev) => {
      const l = (prev ?? []).map((x) => (x.uid === u.uid ? u : x));
      onPendientes?.(l.filter((x) => x.estado === "pendiente").length);
      return l;
    });
  };

  if (!lista) return <Cargando />;

  return (
    <div className="space-y-4">
      <Tarjeta
        titulo={tx("Usuarios y accesos", "Users and access")}
        descripcion={tx(
          "Cualquiera puede registrarse, pero solo entra al Tablero cuando un administrador aprueba su solicitud. \"Desactivar\" no borra nada: la cuenta deja de tener acceso y se puede reactivar.",
          "Anyone can sign up, but only gets into the Dashboard once an administrator approves the request. \"Deactivate\" deletes nothing: the account loses access and can be reactivated."
        )}
        acciones={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setNuevo((v) => !v)} data-ayuda={tx("Da de alta a una persona directamente, ya aprobada. Le llega un correo para elegir su contraseña.", "Registers someone directly, already approved. They get an email to choose a password.")}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold">
              <UserPlus className="w-4 h-4" /> {tx("Agregar usuario", "Add user")}
            </button>
            <button type="button" data-ayuda={tx("Descarga la lista completa de usuarios en CSV.", "Downloads the full user list as CSV.")} onClick={() => descargarArchivo(`usuarios_${new Date().toISOString().slice(0, 10)}.csv`, usuariosACsv(lista, nombres))}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800">
              <Download className="w-4 h-4" /> CSV
            </button>
          </div>
        }
      >
        {nuevo && (
          <AltaDirecta
            municipios={municipios}
            onCreado={async () => {
              setNuevo(false);
              await cargar();
            }}
          />
        )}

        <div className="flex flex-wrap gap-2">
          {(["pendiente", "aprobado", "suspendido", "rechazado", "eliminado", "sin_solicitud"] as EstadoUsuario[]).map((e) => (
            <button key={e} type="button" onClick={() => setFiltroEstado(filtroEstado === e ? "todos" : e)} data-ayuda={tx("Muestra solo los usuarios en este estado (clic otra vez para ver todos).", "Shows only users in this status (click again for all).")}
              className={`min-h-[36px] px-3 rounded-full border text-xs font-bold ${ESTADOS[e].color} ${filtroEstado === e ? "ring-2 ring-[#0E5A6B]" : ""}`}>
              {tx(ESTADOS[e].es, ESTADOS[e].en)}: {conteo[e] ?? 0}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input className={`${estiloCampo} pl-9`} placeholder={tx("Buscar por nombre, correo, institución…", "Search by name, email, institution…")}
              value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </div>
          <select className={estiloCampo} value={filtroRol} onChange={(e) => setFiltroRol(e.target.value as RolUsuario | "todos")}
            aria-label={tx("Filtrar por rol", "Filter by role")}>
            <option value="todos">{tx("Todos los roles", "All roles")}</option>
            {[...ROLES, "ciudadano" as const].map((r) => (
              <option key={r} value={r}>{r === "ciudadano" ? tx("Sin acceso", "No access") : tx(NOMBRES_ROL[r].es, NOMBRES_ROL[r].en)}</option>
            ))}
          </select>
        </div>

        {error && <p role="alert" className="text-xs font-semibold text-rose-800">{error}</p>}

        {visibles.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-600">{tx("No hay usuarios con esos filtros.", "No users match these filters.")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {visibles.map((u) => (
              <FilaUsuario
                key={u.uid}
                u={u}
                abierto={abierto === u.uid}
                onAbrir={() => setAbierto(abierto === u.uid ? null : u.uid)}
                municipios={municipios}
                nombres={nombres}
                onCambio={reemplazar}
              />
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
};

const FilaUsuario: React.FC<{
  u: UsuarioPerfil;
  abierto: boolean;
  onAbrir: () => void;
  municipios: { id: string; nombre: string }[];
  nombres: Map<string, string>;
  onCambio: (u: UsuarioPerfil) => void;
}> = ({ u, abierto, onAbrir, municipios, nombres, onCambio }) => {
  const tx = useTx();
  const estado = u.estado ?? "sin_solicitud";
  const protegido = esProtegido(u.email);
  const [rol, setRol] = useState<RolAcceso>(u.rol === "ciudadano" ? (u.solicitud?.rol ?? "consulta") : u.rol);
  const [muns, setMuns] = useState<string[]>(u.municipios?.length ? u.municipios : (u.solicitud?.municipios ?? []));
  const [datos, setDatos] = useState({
    nombre: u.nombre ?? "", institucion: u.institucion ?? "", cargo: u.cargo ?? "", telefono: u.telefono ?? "", notas_admin: u.notas_admin ?? "",
  });
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);

  const aplicar = async (cambios: Parameters<typeof actualizarUsuario>[1], accion: string, ok: string) => {
    if (necesitaMunicipios(cambios.rol ?? u.rol) && cambios.estado === "aprobado" && !(cambios.municipios ?? muns).length) {
      setAviso({ ok: false, texto: tx("Asigna al menos un municipio a este rol.", "Assign at least one municipality to this role.") });
      return;
    }
    setOcupado(true);
    setAviso(await intentar(() => actualizarUsuario(u, cambios, accion), ok));
    setOcupado(false);
    onCambio({ ...u, ...cambios, decidido_en: cambios.estado ? new Date().toISOString() : u.decidido_en });
  };

  const confirmar = (texto: string) => window.confirm(texto);
  const rolMostrado = u.rol === "ciudadano" ? tx("Sin acceso", "No access") : tx(NOMBRES_ROL[u.rol].es, NOMBRES_ROL[u.rol].en);

  return (
    <li className={estado === "pendiente" ? "bg-amber-50/50" : ""}>
      <button type="button" onClick={onAbrir} data-ayuda={tx("Abre los datos de esta persona para aprobar, editar, suspender o desactivar.", "Opens this person's details to approve, edit, suspend or deactivate.")} className="w-full text-left px-3 py-3 flex flex-wrap items-center gap-3 hover:bg-slate-50">
        <div className="flex-1 min-w-[200px]">
          <div className="text-sm font-semibold text-slate-900">
            {u.nombre || "—"} {protegido && <span className="ml-1 text-[10px] font-bold text-[#0E5A6B]">★ {tx("principal", "principal")}</span>}
          </div>
          <div className="text-xs text-slate-600 font-mono break-all">{u.email}</div>
          {(u.institucion || u.cargo) && <div className="text-xs text-slate-600">{[u.cargo, u.institucion].filter(Boolean).join(" · ")}</div>}
        </div>
        <span className="text-xs font-semibold text-slate-700">{rolMostrado}</span>
        <span className={`px-2.5 py-1 rounded-full border text-[11px] font-bold ${ESTADOS[estado].color}`}>{tx(ESTADOS[estado].es, ESTADOS[estado].en)}</span>
        {abierto ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
      </button>

      {abierto && (
        <div className="px-3 pb-4 space-y-4">
          {u.solicitud && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
              <div><b>{tx("Solicitó", "Requested")}:</b> {tx(NOMBRES_ROL[u.solicitud.rol].es, NOMBRES_ROL[u.solicitud.rol].en)} · {formatoFecha(u.solicitado_en)}</div>
              {u.solicitud.municipios.length > 0 && (
                <div><b>{tx("Municipios", "Municipalities")}:</b> {u.solicitud.municipios.map((m) => nombres.get(m) ?? m).join(", ")}</div>
              )}
              {u.telefono && <div><b>{tx("Teléfono", "Phone")}:</b> {u.telefono}</div>}
            </div>
          )}
          {u.decidido_por && (
            <p className="text-[11px] text-slate-500">{tx("Última decisión", "Last decision")}: {u.decidido_por} · {formatoFecha(u.decidido_en)}</p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Campo etiqueta={tx("Rol", "Role")}>
              <select className={estiloCampo} value={rol} disabled={protegido} onChange={(e) => setRol(e.target.value as RolAcceso)}>
                {ROLES.map((r) => <option key={r} value={r}>{tx(NOMBRES_ROL[r].es, NOMBRES_ROL[r].en)}</option>)}
              </select>
            </Campo>
            <Campo etiqueta={tx("Nombre", "Name")}>
              <input className={estiloCampo} maxLength={120} value={datos.nombre} onChange={(e) => setDatos({ ...datos, nombre: e.target.value })} />
            </Campo>
            <Campo etiqueta={tx("Institución", "Institution")}>
              <input className={estiloCampo} maxLength={200} value={datos.institucion} onChange={(e) => setDatos({ ...datos, institucion: e.target.value })} />
            </Campo>
            <Campo etiqueta={tx("Cargo", "Position")}>
              <input className={estiloCampo} maxLength={120} value={datos.cargo} onChange={(e) => setDatos({ ...datos, cargo: e.target.value })} />
            </Campo>
            <Campo etiqueta={tx("Teléfono", "Phone")}>
              <input className={estiloCampo} maxLength={20} value={datos.telefono} onChange={(e) => setDatos({ ...datos, telefono: e.target.value })} />
            </Campo>
            <Campo etiqueta={tx("Notas internas (solo administradores)", "Internal notes (admins only)")}>
              <input className={estiloCampo} maxLength={500} value={datos.notas_admin} onChange={(e) => setDatos({ ...datos, notas_admin: e.target.value })} />
            </Campo>
          </div>

          {(necesitaMunicipios(rol) || rol === "consulta") && (
            <Campo etiqueta={tx("Municipios asignados", "Assigned municipalities")}
              ayuda={rol === "consulta" ? tx("Opcional: sin municipios, consulta toda la Península.", "Optional: with none, they see the whole Peninsula.") : tx("Solo verá y operará estos municipios, y recibirá sus avisos.", "They will only see and operate these municipalities, and receive their alerts.")}>
              <SelectorMunicipios opciones={municipios} valor={muns} onCambio={setMuns} />
            </Campo>
          )}

          <div className="flex flex-wrap gap-2">
            {estado === "pendiente" || estado === "sin_solicitud" || estado === "rechazado" ? (
              <>
                <button type="button" disabled={ocupado || protegido} data-ayuda={tx("Da acceso con el rol y los municipios elegidos arriba. La persona recibe un correo.", "Grants access with the role and municipalities chosen above. The person gets an email.")}
                  onClick={() => void aplicar({ ...datos, rol, municipios: muns, estado: "aprobado" }, "aprobar", tx("Acceso aprobado. Se avisó por correo.", "Access approved. Email sent."))}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60">
                  <Check className="w-4 h-4" /> {tx("Aprobar", "Approve")}
                </button>
                {estado === "pendiente" && (
                  <button type="button" disabled={ocupado || protegido} data-ayuda={tx("Rechaza la solicitud. La persona recibe un correo y puede corregirla y volver a enviarla.", "Rejects the request. The person gets an email and can correct and resend it.")}
                    onClick={() => confirmar(tx("¿Rechazar esta solicitud? La persona recibirá un correo y podrá corregirla.", "Reject this request? The person will be emailed and can correct it.")) &&
                      void aplicar({ estado: "rechazado", notas_admin: datos.notas_admin }, "rechazar", tx("Solicitud rechazada.", "Request rejected."))}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-rose-300 text-rose-800 text-sm font-semibold disabled:opacity-60">
                    <X className="w-4 h-4" /> {tx("Rechazar", "Reject")}
                  </button>
                )}
              </>
            ) : (
              <BotonGuardar guardando={ocupado}
                onClick={() => void aplicar(protegido ? { ...datos, municipios: muns } : { ...datos, rol, municipios: muns }, "editar", tx("Cambios guardados.", "Changes saved."))}
                texto={tx("Guardar cambios", "Save changes")} ayuda={tx("Guarda el rol, los municipios y los datos de esta persona. Queda en la bitácora.", "Saves this person's role, municipalities and details. Recorded in the audit log.")} />
            )}

            {!protegido && estado === "aprobado" && (
              <button type="button" disabled={ocupado} data-ayuda={tx("Quita el acceso temporalmente (por ejemplo, vacaciones o cambio de cargo). Se puede reactivar.", "Removes access temporarily (e.g. leave or role change). Can be reactivated.")}
                onClick={() => confirmar(tx("¿Suspender temporalmente este acceso?", "Temporarily suspend this access?")) &&
                  void aplicar({ estado: "suspendido" }, "suspender", tx("Acceso suspendido.", "Access suspended."))}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-orange-300 text-orange-800 text-sm font-semibold">
                <Ban className="w-4 h-4" /> {tx("Suspender", "Suspend")}
              </button>
            )}
            {!protegido && (estado === "suspendido" || estado === "eliminado") && (
              <button type="button" disabled={ocupado} data-ayuda={tx("Devuelve el acceso con el rol y los municipios de arriba.", "Restores access with the role and municipalities above.")}
                onClick={() => void aplicar({ estado: "aprobado", rol, municipios: muns }, "reactivar", tx("Acceso reactivado.", "Access reactivated."))}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-emerald-300 text-emerald-800 text-sm font-semibold">
                <RotateCcw className="w-4 h-4" /> {tx("Reactivar", "Reactivate")}
              </button>
            )}
            {!protegido && estado !== "eliminado" && (
              <button type="button" disabled={ocupado} data-ayuda={tx("Equivale a borrar: la cuenta pierde todo acceso y deja de recibir avisos, pero no se elimina ningún dato y se puede reactivar.", "Equivalent to deleting: the account loses all access and alerts, but no data is removed and it can be reactivated.")}
                onClick={() => confirmar(tx("¿Desactivar esta cuenta? No se borra nada y se puede reactivar después.", "Deactivate this account? Nothing is deleted and it can be reactivated later.")) &&
                  void aplicar({ estado: "eliminado" }, "desactivar", tx("Cuenta desactivada.", "Account deactivated."))}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold">
                <Trash2 className="w-4 h-4" /> {tx("Desactivar", "Deactivate")}
              </button>
            )}
          </div>
          {protegido && (
            <p className="text-[11px] text-slate-500">{tx("Administrador principal: su rol y estado no se pueden cambiar desde la plataforma.", "Principal administrator: role and status cannot be changed from the platform.")}</p>
          )}
          <Mensaje aviso={aviso} />
        </div>
      )}
    </li>
  );
};

const AltaDirecta: React.FC<{ municipios: { id: string; nombre: string }[]; onCreado: () => Promise<void> }> = ({ municipios, onCreado }) => {
  const tx = useTx();
  const [d, setD] = useState({ email: "", nombre: "", institucion: "", cargo: "", telefono: "" });
  const [rol, setRol] = useState<RolAcceso>("municipio");
  const [muns, setMuns] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);

  const crear = async () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) {
      setAviso({ ok: false, texto: tx("Escribe un correo válido.", "Enter a valid email.") });
      return;
    }
    if (!d.nombre.trim()) {
      setAviso({ ok: false, texto: tx("Escribe el nombre.", "Enter the name.") });
      return;
    }
    if (necesitaMunicipios(rol) && !muns.length) {
      setAviso({ ok: false, texto: tx("Asigna al menos un municipio.", "Assign at least one municipality.") });
      return;
    }
    setOcupado(true);
    const r = await intentar(() => crearUsuarioDirecto({ ...d, rol, municipios: muns }),
      tx("Cuenta creada y aprobada. La persona recibirá un correo para elegir su contraseña.", "Account created and approved. The person will get an email to choose a password."));
    setOcupado(false);
    setAviso(r);
    if (r?.ok) window.setTimeout(() => void onCreado(), 1500);
  };

  return (
    <div className="rounded-xl border border-[#0E5A6B]/30 bg-[#0E5A6B]/5 p-4 space-y-3">
      <h3 className="text-sm font-bold text-slate-900">{tx("Alta directa (queda aprobada)", "Direct sign-up (approved)")}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Campo etiqueta={tx("Correo", "Email")}><input type="email" className={estiloCampo} value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Nombre completo", "Full name")}><input className={estiloCampo} maxLength={120} value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Institución", "Institution")}><input className={estiloCampo} maxLength={200} value={d.institucion} onChange={(e) => setD({ ...d, institucion: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Cargo", "Position")}><input className={estiloCampo} maxLength={120} value={d.cargo} onChange={(e) => setD({ ...d, cargo: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Teléfono", "Phone")}><input className={estiloCampo} maxLength={20} value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Rol", "Role")}>
          <select className={estiloCampo} value={rol} onChange={(e) => setRol(e.target.value as RolAcceso)}>
            {ROLES.map((r) => <option key={r} value={r}>{tx(NOMBRES_ROL[r].es, NOMBRES_ROL[r].en)}</option>)}
          </select>
        </Campo>
      </div>
      {(necesitaMunicipios(rol) || rol === "consulta") && <SelectorMunicipios opciones={municipios} valor={muns} onCambio={setMuns} />}
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={ocupado} onClick={() => void crear()} texto={tx("Crear cuenta", "Create account")} ayuda={tx("Crea la cuenta ya aprobada y envía a la persona el correo para elegir su contraseña.", "Creates the approved account and emails the person to choose a password.")} />
        <Mensaje aviso={aviso} />
      </div>
    </div>
  );
};
