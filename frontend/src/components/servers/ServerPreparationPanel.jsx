import { useEffect, useRef, useState } from "react";
import {
  getPreparationEvents,
  getPreparationState,
  retryPreparationStep,
  startPreparation
} from "../../services/preparationService";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useToast } from "../ui/toastContext";

const POLL_MS = 2000;
const MAX_LOG_LINES = 500;

const STEP_LABELS = {
  inspect: "Inspeccionar servidor",
  packages: "Actualizar paquetes",
  docker: "Instalar Docker",
  "docker-service": "Servicio Docker",
  "edge-network": "Red serverhub-edge",
  caddy: "Proxy Caddy",
  firewall: "Firewall",
  "deploy-user": "Usuario deploy"
};

const STEP_DESCRIPTIONS = {
  inspect: "Distribución, RAM, disco, puertos, Docker, Caddy y SSH. Solo lectura.",
  packages: "Actualiza el índice y los paquetes instalados sin preguntar.",
  docker: "Repositorio oficial de Docker CE y plugin de Compose.",
  "docker-service": "Habilita Docker al arrancar y comprueba que responde.",
  "edge-network": "Crea la red compartida para los contenedores.",
  caddy: "Contenedor del proxy en los puertos 80 y 443.",
  firewall: "Permite el puerto SSH real, 80 y 443 antes de activarse.",
  "deploy-user": "Crea el usuario deploy y lo añade al grupo docker."
};

const PREPARATION_LABELS = {
  PENDING: "Pendiente",
  RUNNING: "En curso",
  COMPLETED: "Completada",
  FAILED: "Fallida",
  BLOCKED: "Bloqueada"
};

const STEP_STATUS_LABELS = {
  PENDING: "Pendiente",
  RUNNING: "En curso",
  COMPLETED: "Completado",
  FAILED: "Fallido",
  BLOCKED: "Bloqueado",
  SKIPPED: "Omitido"
};

function textoEstado(status) {
  return STEP_STATUS_LABELS[status] || status || "Pendiente";
}

function textoPreparacion(status) {
  return PREPARATION_LABELS[status] || status || "Sin ejecutar";
}

function claseEstado(status) {
  return `prep-status prep-status--${(status || "PENDING").toLowerCase()}`;
}

function descripcion(item) {
  if (typeof item === "string") return item;
  return item?.message || item?.code || "Sin detalle";
}

function PreflightBox({ preflight }) {
  if (!preflight) return null;

  const bloqueos = preflight.bloqueos || [];
  const avisos = preflight.avisos || [];

  return (
    <div
      className={`prep-preflight${preflight.ok ? "" : " prep-preflight--blocked"}`}
    >
      <strong>
        {preflight.ok ? "Preflight sin bloqueos" : "Preflight bloqueado"}
      </strong>

      {bloqueos.length > 0 && (
        <ul className="prep-list prep-list--danger">
          {bloqueos.map((item, indice) => (
            <li key={`bloqueo-${indice}`}>{descripcion(item)}</li>
          ))}
        </ul>
      )}

      {avisos.length > 0 && (
        <ul className="prep-list prep-list--warn">
          {avisos.map((item, indice) => (
            <li key={`aviso-${indice}`}>{descripcion(item)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ResumenInspeccion({ sistema, hechos }) {
  if (!sistema && !hechos) return null;

  const distro = [
    sistema?.distro || sistema?.family || "Linux",
    sistema?.release
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <dl className="prep-facts">
      <div>
        <dt>Distribución</dt>
        <dd>{distro}</dd>
      </div>
      <div>
        <dt>Puerto SSH</dt>
        <dd>{hechos?.puertoSsh ?? "—"}</dd>
      </div>
      <div>
        <dt>Docker</dt>
        <dd>{hechos?.docker?.instalado ? "Instalado" : "No instalado"}</dd>
      </div>
      <div>
        <dt>Caddy</dt>
        <dd>{hechos?.caddy?.activo ? "Activo" : "Detenido"}</dd>
      </div>
      <div>
        <dt>Firewall</dt>
        <dd>
          {hechos?.firewall?.gestor || "—"}
          {hechos?.firewall?.activo ? " (activo)" : ""}
        </dd>
      </div>
      <div>
        <dt>SELinux</dt>
        <dd>{hechos?.selinux || "—"}</dd>
      </div>
    </dl>
  );
}

function ServerPreparationPanel({ serverId, adminToken }) {
  const showToast = useToast();
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [confirmando, setConfirmando] = useState(null);
  const [logs, setLogs] = useState([]);

  const cursor = useRef({ commandId: null, seq: 0 });
  const logRef = useRef(null);

  useEffect(() => {
    let cancelado = false;
    let enVuelo = false;

    async function cargarEventos(estado) {
      if (estado.preparation?.status !== "RUNNING") return;

      const activo = (estado.steps || []).find(
        (paso) => paso.status === "RUNNING" && paso.command_id
      );

      if (!activo) return;

      if (cursor.current.commandId !== activo.command_id) {
        cursor.current = {
          commandId: activo.command_id,
          seq: 0
        };
        setLogs((previos) => [
          ...previos,
          {
            key: `separador-${activo.command_id}`,
            separator: true,
            step: activo.step
          }
        ]);
      }

      try {
        const respuesta = await getPreparationEvents(
          adminToken,
          serverId,
          activo.command_id,
          cursor.current.seq
        );

        if (cancelado || !respuesta?.events) return;

        const nuevas = respuesta.events.map((evento) => ({
          key: `${activo.command_id}-${evento.seq}`,
          stream: evento.stream,
          message: evento.message
        }));

        if (nuevas.length > 0) {
          setLogs((previos) =>
            [...previos, ...nuevas].slice(-MAX_LOG_LINES)
          );
        }

        cursor.current.seq = respuesta.nextSeq ?? cursor.current.seq;
      } catch (fallo) {
        console.error(fallo);
      }
    }

    async function consultar() {
      if (enVuelo) return;
      enVuelo = true;

      try {
        const estado = await getPreparationState(adminToken, serverId);

        if (cancelado) return;

        if (!estado) {
          setError("La sesión administrativa no es válida");
          return;
        }

        if (estado.success === false) {
          setError(
            estado.message || "No se pudo leer la preparación"
          );
          return;
        }

        setError("");
        setDatos(estado);
        await cargarEventos(estado);
      } catch (fallo) {
        if (!cancelado) {
          setError(
            fallo.message || "No se pudo leer la preparación"
          );
        }
      } finally {
        enVuelo = false;
        if (!cancelado) setCargando(false);
      }
    }

    consultar();
    const intervalo = setInterval(consultar, POLL_MS);

    return () => {
      cancelado = true;
      clearInterval(intervalo);
    };
  }, [serverId, adminToken]);

  useEffect(() => {
    const caja = logRef.current;
    if (caja) caja.scrollTop = caja.scrollHeight;
  }, [logs]);

  const preparacion = datos?.preparation || null;
  const agente = datos?.agent || null;
  const puedeIniciar = Boolean(datos?.canStart);
  const receta = datos?.stepsRecipe || [];
  const pasos = preparacion
    ? datos?.steps || []
    : receta.map((step, indice) => ({
        step,
        position: indice,
        status: "PENDING"
      }));
  const completados = pasos.filter(
    (paso) => paso.status === "COMPLETED"
  ).length;
  const enCurso = preparacion?.status === "RUNNING";
  const motivo = datos?.reason;

  async function lanzar(mode) {
    setTrabajando(true);

    try {
      const respuesta = await startPreparation(
        adminToken,
        serverId,
        mode
      );

      if (!respuesta?.success) {
        throw new Error(
          respuesta?.message || "No se pudo iniciar la preparación"
        );
      }

      setDatos(respuesta);
      cursor.current = { commandId: null, seq: 0 };
      setLogs([]);
      setConfirmando(null);
      showToast(
        mode === "INSPECT"
          ? "Revisión del servidor en cola"
          : "Preparación del servidor en cola"
      );
    } catch (fallo) {
      showToast(fallo.message || "No se pudo iniciar", "danger");
    } finally {
      setTrabajando(false);
    }
  }

  async function reintentar(step) {
    setTrabajando(true);

    try {
      const respuesta = await retryPreparationStep(
        adminToken,
        serverId,
        step
      );

      if (!respuesta?.success) {
        throw new Error(
          respuesta?.message || "No se pudo reintentar el paso"
        );
      }

      setDatos(respuesta);
      cursor.current = { commandId: null, seq: 0 };
      showToast(`Reintentando ${STEP_LABELS[step] || step}`);
    } catch (fallo) {
      showToast(fallo.message || "No se pudo reintentar", "danger");
    } finally {
      setTrabajando(false);
    }
  }

  if (cargando) {
    return <p className="modal__sub">Leyendo el estado del servidor...</p>;
  }

  return (
    <section className="section prep-panel">
      <div className="section__head">
        <div>
          <h2 className="section__title">Preparación</h2>
          <p className="modal__sub">
            Un comando por paso. El estado sobrevive si el agente se
            reinicia.
          </p>
        </div>

        <div className="prep-panel__agent">
          {agente && (
            <span className={claseEstado(agente.supported ? "COMPLETED" : "FAILED")}>
              v{agente.version || "?"}
            </span>
          )}
          <span className={claseEstado(preparacion?.status || "PENDING")}>
            {textoPreparacion(preparacion?.status)}
          </span>
        </div>
      </div>

      {error && (
        <div className="sh-alert" role="alert">
          {error}
        </div>
      )}

      {motivo && !enCurso && (
        <div className="sh-alert sh-alert--info" role="status">
          {motivo}
        </div>
      )}

      <div className="prep-actions">
        <Button
          variant="ghost"
          disabled={!puedeIniciar || trabajando}
          onClick={() => setConfirmando("INSPECT")}
        >
          Revisar servidor
        </Button>

        <Button
          variant="primary"
          disabled={!puedeIniciar || trabajando}
          onClick={() => setConfirmando("FULL")}
        >
          Preparar servidor
        </Button>
      </div>

      {preparacion && (
        <p className="modal__sub">
          Ejecución #{preparacion.id} · modo {preparacion.mode} ·{" "}
          {completados} de {pasos.length} pasos completados
          {preparacion.current_step
            ? ` · paso actual: ${STEP_LABELS[preparacion.current_step] || preparacion.current_step}`
            : ""}
        </p>
      )}

      {preparacion?.mode === "INSPECT" &&
        preparacion?.status === "COMPLETED" && (
          <div className="sh-alert sh-alert--info" role="status">
            Revisión completada. Revisa el preflight y después ejecuta
            «Preparar servidor».
          </div>
        )}

      {preparacion?.requires_reboot && (
        <div className="sh-alert" role="status">
          Hay un reinicio pendiente. Termina la preparación y reinicia
          el servidor cuando puedas.
        </div>
      )}

      {preparacion?.warnings?.length > 0 && (
        <ul className="prep-list prep-list--warn">
          {preparacion.warnings.map((aviso, indice) => (
            <li key={`prep-aviso-${indice}`}>{descripcion(aviso)}</li>
          ))}
        </ul>
      )}

      <ol className="prep-steps">
        {pasos.map((paso, indice) => {
          const resumen = paso.summary || {};
          const preflight = resumen.preflight;
          const reintentable =
            (paso.status === "FAILED" ||
              paso.status === "BLOCKED") &&
            preparacion?.current_step === paso.step;

          return (
            <li
              key={paso.step}
              className={`prep-step prep-step--${(paso.status || "PENDING").toLowerCase()}`}
            >
              <div className="prep-step__head">
                <span className="prep-step__index">{indice + 1}</span>

                <div className="prep-step__title">
                  <strong>
                    {STEP_LABELS[paso.step] || paso.step}
                  </strong>
                  <span className="prep-step__desc">
                    {STEP_DESCRIPTIONS[paso.step] || ""}
                  </span>
                </div>

                <span className={claseEstado(paso.status)}>
                  {textoEstado(paso.status)}
                </span>
              </div>

              {paso.error && (
                <p className="prep-error">{paso.error}</p>
              )}

              {paso.warnings?.length > 0 && (
                <ul className="prep-list prep-list--warn">
                  {paso.warnings.map((aviso, posicion) => (
                    <li key={`paso-aviso-${posicion}`}>
                      {descripcion(aviso)}
                    </li>
                  ))}
                </ul>
              )}

              {paso.step === "inspect" && paso.status === "COMPLETED" && (
                <ResumenInspeccion
                  sistema={resumen.sistema}
                  hechos={resumen.hechos}
                />
              )}

              <PreflightBox preflight={preflight} />

              {reintentable && (
                <Button
                  variant="ghost"
                  className="sh-btn--sm prep-retry"
                  disabled={!puedeIniciar || trabajando}
                  onClick={() => reintentar(paso.step)}
                >
                  Reintentar este paso
                </Button>
              )}
            </li>
          );
        })}
      </ol>

      <div className="prep-log">
        <div className="prep-log__head">
          <h3>Log en vivo</h3>
          <span className="modal__sub">{logs.filter((linea) => !linea.separator).length} líneas</span>
        </div>

        <div className="prep-log__body" ref={logRef}>
          {logs.length === 0 ? (
            <span className="prep-log__empty">
              Sin actividad todavía.
            </span>
          ) : (
            logs.map((linea) =>
              linea.separator ? (
                <div
                  key={linea.key}
                  className="prep-log__line prep-log__line--system"
                >
                  --- {STEP_LABELS[linea.step] || linea.step} ---
                </div>
              ) : (
                <div
                  key={linea.key}
                  className={`prep-log__line prep-log__line--${linea.stream || "stdout"}`}
                >
                  {linea.message}
                </div>
              )
            )
          )}
        </div>
      </div>

      {confirmando === "INSPECT" && (
        <ConfirmDialog
          title="Revisar servidor"
          message="Se ejecutará solo la inspección: no se instala ni se cambia nada. El agente debe estar en línea y ser Linux."
          confirmLabel="Revisar"
          loading={trabajando}
          loadingLabel="Iniciando..."
          onCancel={() => setConfirmando(null)}
          onConfirm={() => lanzar("INSPECT")}
        />
      )}

      {confirmando === "FULL" && (
        <ConfirmDialog
          title="Preparar servidor"
          message="Se actualizarán paquetes, se instalará Docker, se creará el contenedor Caddy y se cambiarán las reglas del firewall, incluido el puerto SSH real. La operación puede tardar varios minutos."
          confirmLabel="Preparar servidor"
          loading={trabajando}
          loadingLabel="Iniciando..."
          onCancel={() => setConfirmando(null)}
          onConfirm={() => lanzar("FULL")}
        />
      )}
    </section>
  );
}

export default ServerPreparationPanel;
