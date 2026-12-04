/**
 * Descripciones emergentes de los botones (atributo data-ayuda; ver components/AyudaFlotante.tsx).
 * Español e inglés; en maya se muestra el español mientras no haya traducción revisada.
 */
import { useI18n } from "../i18n";

type Texto = [es: string, en: string];

export const AYUDAS: Record<string, Texto> = {
  // ---------------------------------------------------------------- Barra superior y navegación
  "barra.logo": ["Ir al mapa de riesgo (inicio).", "Go to the risk map (home)."],
  "barra.idioma": ["Cambia el idioma de toda la plataforma a {{idioma}}.", "Switches the whole platform to {{idioma}}."],
  "barra.cerrarSesion": ["Cierra tu sesión en este dispositivo. Tus datos y permisos no cambian.", "Signs you out on this device. Your data and permissions don't change."],
  "barra.instalar": ["Instala VigiVector como aplicación en este dispositivo: abre más rápido y funciona sin conexión.", "Installs VigiVector as an app on this device: opens faster and works offline."],
  "barra.instalarIOS": ["Muestra cómo agregar VigiVector a la pantalla de inicio del iPhone o iPad.", "Shows how to add VigiVector to the iPhone or iPad home screen."],
  "barra.actualizacion": ["Fecha de la última actualización de los datos. Clic para ver el estado de cada fuente (casos, clima, lluvia…).", "When the data was last updated. Click to see the status of each source (cases, weather, rainfall…)."],
  "barra.reintentarDatos": ["Vuelve a intentar descargar los datos del mapa.", "Tries to download the map data again."],
  "nav.mapa": ["Mapa de riesgo de brote de dengue por municipio, con el pronóstico de las próximas semanas y la prioridad estructural de cada colonia.", "Dengue outbreak risk map by municipality, with the forecast for the coming weeks and each neighbourhood's structural priority."],
  "nav.reportar": ["Reporta un posible criadero de mosquitos con una foto. Ayuda a las brigadas a encontrar focos.", "Report a possible mosquito breeding site with a photo. Helps brigades find hotspots."],
  "nav.tablero": ["Herramientas para municipios y brigadas: rutas, reportes, cargas de campo, comparaciones, histórico y avisos. Requiere acceso aprobado.", "Tools for municipalities and brigades: routes, reports, field uploads, comparisons, history and alerts. Requires approved access."],
  "nav.simulador": ["Simula cuánto bajaría el riesgo si se eliminan criaderos en ciertas colonias, y genera el reporte mensual en PDF.", "Simulates how much risk would drop by removing breeding sites in chosen neighbourhoods, and builds the monthly PDF report."],
  "nav.conoceme": ["Cómo funciona VigiVector: fuentes de datos, modelo, validación, descargas y cómo citarlo.", "How VigiVector works: data sources, model, validation, downloads and how to cite it."],
  "nav.administracion": ["Usuarios, configuración de la plataforma y operación del sistema (solo administradores).", "Users, platform settings and system operation (administrators only)."],
  "general.cerrar": ["Cierra este panel.", "Closes this panel."],
  "general.cerrarMensaje": ["Oculta este mensaje.", "Hides this message."],
  "general.recargar": ["Vuelve a cargar la página.", "Reloads the page."],
  "general.sincronizar": ["Envía ahora los reportes que guardaste sin conexión.", "Sends the reports you saved offline now."],

  // ---------------------------------------------------------------- Mapa
  "mapa.borrarBusqueda": ["Borra lo que escribiste en el buscador.", "Clears the search box."],
  "mapa.resultado": ["Centra el mapa en este lugar y abre su ficha de riesgo.", "Centres the map on this place and opens its risk card."],
  "mapa.miUbicacion": ["Centra el mapa en tu ubicación (el navegador pide permiso; tu ubicación no se guarda).", "Centres the map on your location (the browser asks for permission; it isn't stored)."],
  "mapa.capas": ["Muestra u oculta capas del mapa, como los reportes ciudadanos y la infraestructura.", "Shows or hides map layers such as citizen reports and infrastructure."],
  "mapa.nivelRojo": ["Acerca el mapa a las zonas en alerta (rojo).", "Zooms to the areas on alert (red)."],
  "mapa.nivelNaranja": ["Acerca el mapa a las zonas en precaución (naranja).", "Zooms to the areas on caution (orange)."],
  "mapa.nivelAmarillo": ["Acerca el mapa a las zonas en vigilancia (amarillo).", "Zooms to the areas under watch (yellow)."],
  "mapa.escalaColonias": ["Cambia a la priorización por colonia: ordena las colonias de cada municipio por vulnerabilidad estructural para decidir dónde actuar primero. No es un pronóstico por colonia.", "Switches to neighbourhood prioritisation: ranks each municipality's neighbourhoods by structural vulnerability to decide where to act first. It is not a neighbourhood forecast."],
  "mapa.escalaMunicipios": ["Cambia a ver el riesgo por municipio.", "Switches to risk by municipality."],
  "mapa.leyenda": ["Muestra qué significa cada color del semáforo de riesgo.", "Shows what each risk colour means."],
  "mapa.reproducir": ["Reproduce el pronóstico semana por semana como animación.", "Plays the forecast week by week as an animation."],
  "mapa.pausar": ["Detiene la animación en la semana actual.", "Stops the animation at the current week."],
  "mapa.semana": ["Muestra el riesgo de esta semana en el mapa.", "Shows this week's risk on the map."],
  "ficha.compartir": ["Copia o comparte un enlace que abre el mapa directo en esta zona.", "Copies or shares a link that opens the map right on this area."],
  "ficha.reportarAqui": ["Abre el formulario de reporte con esta zona ya seleccionada.", "Opens the report form with this area already selected."],

  // ---------------------------------------------------------------- Reportar
  "reportar.tomarFoto": ["Abre la cámara o la galería para elegir la foto del criadero.", "Opens the camera or gallery to pick the photo of the breeding site."],
  "reportar.cambiarFoto": ["Elige otra foto en lugar de la actual.", "Picks a different photo."],
  "reportar.siguiente": ["Continúa al siguiente paso del reporte.", "Goes to the next step."],
  "reportar.atras": ["Regresa al paso anterior sin perder lo que llenaste.", "Goes back without losing what you filled in."],
  "reportar.gps": ["Usa el GPS del teléfono para ubicar el reporte (solo se publica la colonia, no el punto exacto).", "Uses the phone's GPS to locate the report (only the neighbourhood is published, not the exact point)."],
  "reportar.tipo": ["Elige qué tipo de criadero es; ayuda a la brigada a saber qué llevar.", "Choose the kind of breeding site; helps the brigade know what to bring."],
  "reportar.enviar": ["Envía el reporte. La IA revisa la foto y, si no hay conexión, se guarda y se envía después.", "Sends the report. AI checks the photo; if offline, it is saved and sent later."],
  "reportar.nuevo": ["Empieza un reporte nuevo.", "Starts a new report."],
  "reportar.volverMapa": ["Regresa al mapa de riesgo.", "Back to the risk map."],

  // ---------------------------------------------------------------- Acceso
  "acceso.google": ["Entra con tu cuenta de Google. Si es la primera vez, después llenarás la solicitud de acceso.", "Sign in with your Google account. First time? You'll then fill in the access request."],
  "acceso.entrar": ["Entra con tu correo y contraseña.", "Sign in with your email and password."],
  "acceso.crear": ["Crea tu cuenta. Te llegará un correo para verificarla y luego llenarás la solicitud de acceso.", "Creates your account. You'll get an email to verify it and then fill in the access request."],
  "acceso.alternar": ["Cambia entre iniciar sesión y crear una cuenta nueva.", "Switches between signing in and creating a new account."],
  "acceso.yaVerifique": ["Comprueba si ya abriste el enlace de verificación del correo.", "Checks whether you already opened the verification link."],
  "acceso.reenviar": ["Vuelve a enviar el correo de verificación (revisa también la carpeta de spam).", "Resends the verification email (check spam too)."],
  "acceso.enviarSolicitud": ["Envía tu solicitud. Los administradores reciben un aviso y te llegará un correo cuando la revisen.", "Sends your request. Administrators are notified and you'll get an email once it's reviewed."],
  "acceso.corregir": ["Cambia los datos de tu solicitud mientras sigue pendiente.", "Edit your request while it is still pending."],
  "acceso.reintentar": ["Vuelve a intentar cargar tu perfil.", "Tries to load your profile again."],
  "acceso.actualizar": ["Revisa si tu solicitud ya fue aprobada.", "Checks whether your request has been approved."],

  // ---------------------------------------------------------------- Tablero
  "tablero.tab.prioridades": ["Los municipios con mayor riesgo a +14 días de toda la Península, para repartir un número fijo de visitas de brigada cada semana.", "The highest +14-day risk municipalities across the Peninsula, to allocate a fixed number of brigade visits each week."],
  "tablero.prioridades.mapa": ["Abre este municipio en el mapa con su ficha de riesgo.", "Opens this municipality on the map with its risk card."],
  "tablero.tab.rutas": ["Colonias prioritarias del municipio y ruta optimizada para la brigada, con PDF para imprimir.", "Priority neighbourhoods and an optimised brigade route, with a printable PDF."],
  "tablero.tab.bandeja": ["Reportes ciudadanos del municipio: confirmar, descartar o marcar como atendidos.", "Citizen reports for the municipality: confirm, discard or mark as handled."],
  "tablero.tab.brigadas": ["Carga de ovitrampas y encuestas larvarias (Excel o CSV) y registro de acciones de brigada.", "Upload ovitraps and larval surveys (Excel or CSV) and record brigade actions."],
  "tablero.tab.comparar": ["Compara la evolución del riesgo y los casos entre varios municipios.", "Compares risk and case trends across municipalities."],
  "tablero.tab.historico": ["Qué tan bien acertó el pronóstico frente a los casos reales, con métricas e intervalos de confianza.", "How well the forecast matched real cases, with metrics and confidence intervals."],
  "tablero.tab.boletines": ["Boletines semanales en PDF para descargar.", "Weekly PDF bulletins to download."],
  "tablero.tab.avisos": ["Elige cómo quieres recibir avisos cuando suba el riesgo (correo, notificación, boletín).", "Choose how to get alerts when risk rises (email, notification, bulletin)."],
  "tablero.ordenar": ["Invierte el orden de la lista por índice de riesgo (IRV).", "Reverses the list order by risk index (VRI)."],
  "tablero.verEnMapa": ["Abre esta colonia en el mapa con su ficha de riesgo.", "Opens this neighbourhood on the map with its risk card."],
  "tablero.rutaPdf": ["Descarga la ruta de la brigada en PDF para imprimir, con el orden de visita.", "Downloads the brigade route as a printable PDF with the visit order."],
  "tablero.filtroEstado": ["Muestra solo los reportes en este estado.", "Shows only reports in this status."],
  "tablero.ampliarFoto": ["Ve la foto del reporte en grande.", "Shows the report photo full size."],
  "tablero.validar": ["Confirma que el reporte es un criadero real: cuenta en la señal de campo del municipio.", "Confirms the report is a real breeding site: it counts in the municipality's field signal."],
  "tablero.rechazar": ["Descarta el reporte (no es criadero o la foto no sirve): deja de contar en la señal de campo.", "Discards the report (not a breeding site or unusable photo): it stops counting in the field signal."],
  "tablero.atendido": ["Marca que la brigada ya atendió este criadero. Solo un administrador puede deshacerlo.", "Marks that the brigade already handled this site. Only an administrator can undo it."],
  "tablero.plantillaExcel": ["Descarga la plantilla en Excel para llenar ovitrampas o encuestas larvarias.", "Downloads the Excel template for ovitraps or larval surveys."],
  "tablero.plantillaCsv": ["Descarga la misma plantilla en formato CSV.", "Downloads the same template as CSV."],
  "tablero.confirmarCarga": ["Guarda las filas válidas. Se suman a la señal de campo en la siguiente actualización de datos.", "Saves the valid rows. They feed the field signal on the next data update."],
  "tablero.registrarAccion": ["Guarda la acción de brigada (descacharrización, nebulización…). Se usa para evaluar si bajó el riesgo.", "Saves the brigade action (clean-up, fogging…). Used to assess whether risk went down."],
  "tablero.quitarMunicipio": ["Quita este municipio de la comparación.", "Removes this municipality from the comparison."],
  "tablero.descargarPeriodos": ["Descarga la tabla de desempeño por periodo en CSV.", "Downloads the performance-by-period table as CSV."],
  "tablero.avisoCanal": ["Activa o desactiva este canal de avisos para tu cuenta.", "Turns this alert channel on or off for your account."],
  "tablero.activarPush": ["Permite que este navegador reciba notificaciones de VigiVector cuando suba el riesgo.", "Lets this browser receive VigiVector notifications when risk rises."],

  // ---------------------------------------------------------------- Simulador
  "simulador.criticas": ["Selecciona las 10 colonias de mayor prioridad estructural en los municipios en alerta.", "Selects the 10 highest structural-priority neighbourhoods in municipalities on alert."],
  "simulador.limpiar": ["Quita todas las colonias seleccionadas.", "Clears all selected neighbourhoods."],
  "simulador.semana": ["Elige cuándo se haría la intervención; mientras más pronto, mayor el efecto estimado.", "Choose when the intervention happens; the sooner, the larger the estimated effect."],
  "simulador.pdf": ["Genera el reporte mensual en PDF con el pronóstico y el escenario simulado.", "Generates the monthly PDF report with the forecast and the simulated scenario."],

  // ---------------------------------------------------------------- Administración (cita y autores)
  "admin.subirAutor": ["Sube a este autor una posición en la cita.", "Moves this author up one position in the citation."],
  "admin.bajarAutor": ["Baja a este autor una posición en la cita.", "Moves this author down one position."],
  "admin.quitarAutor": ["Quita a este autor de la cita.", "Removes this author from the citation."],
  "admin.agregarAutor": ["Agrega otro autor a la cita (nombre, institución y ORCID).", "Adds another author (name, institution and ORCID)."],
  "admin.guardarCita": ["Guarda los autores. La cita (CITATION.cff y Zenodo) se actualiza en la siguiente corrida.", "Saves the authors. The citation (CITATION.cff and Zenodo) updates on the next run."],
};

/** Texto de ayuda en el idioma actual, con variables {{nombre}}. */
export function useAyuda() {
  const { idioma } = useI18n();
  return (clave: string, vars?: Record<string, string>): string => {
    const t = AYUDAS[clave];
    if (!t) return "";
    let s = idioma === "en" ? t[1] : t[0];
    for (const [k, v] of Object.entries(vars ?? {})) s = s.replaceAll(`{{${k}}}`, v);
    return s;
  };
}
