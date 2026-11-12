import { useEffect, useState } from "react";
import { getAgentUpdateState, requestAgentUpdate } from "../../services/agentUpdateService";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useToast } from "../ui/toastContext";

const ESTADO_ACTUALIZANDO =
  new Set(["PENDING", "INSTALLING"]);

function textoEstado(estado) {
  if (!estado) return "Sin datos";
  if (estado.status === "PENDING") return "En cola";
  if (estado.status === "INSTALLING") return "Instalando...";
  if (estado.status === "SUCCESS") return "Completada";
  if (estado.status === "ROLLED_BACK") return "Revertida";
  if (estado.status === "FAILED") return "Fallida";
  return estado.status;
}

function AgentUpdatePanel({ serverId, adminToken }) {
  const showToast = useToast();
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [revertiendo, setRevertiendo] = useState(false);

  useEffect(() => {
    let cancelado = false;

    async function cargar() {
      try {
        const estado = await getAgentUpdateState(
          adminToken,
          serverId
        );
        if (!cancelado && estado) setDatos(estado);
      } catch (error) {
        if (!cancelado) console.error(error);
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    cargar();
    const intervalo = setInterval(cargar, 3000);
    return () => {
      cancelado = true;
      clearInterval(intervalo);
    };
  }, [serverId, adminToken]);

  const intento = datos?.latestAttempt;
  const actualizando =
    !!intento && ESTADO_ACTUALIZANDO.has(intento.status);

  async function actualizar() {
    if (!datos?.availableVersion) return;
    setTrabajando(true);
    try {
      const respuesta = await requestAgentUpdate(
        adminToken,
        serverId,
        datos.availableVersion,
        false
      );
      if (!respuesta?.success) {
        throw new Error(respuesta?.message || "No se pudo actualizar");
      }
      showToast(`Actualización a ${datos.availableVersion} en cola`);
      setConfirmando(false);
      try {
        const estado = await getAgentUpdateState(adminToken, serverId);
        if (estado) setDatos(estado);
      } catch (error) {
        console.error(error);
      }
    } catch (error) {
      showToast(error.message || "No se pudo actualizar", "danger");
    } finally {
      setTrabajando(false);
    }
  }

  async function revertir() {
    if (!datos?.rollbackTarget) return;
    setTrabajando(true);
    try {
      const respuesta = await requestAgentUpdate(
        adminToken,
        serverId,
        datos.rollbackTarget,
        true
      );
      if (!respuesta?.success) {
        throw new Error(respuesta?.message || "No se pudo revertir");
      }
      showToast(`Reversión a ${datos.rollbackTarget} en cola`);
      setRevertiendo(false);
      try {
        const estado = await getAgentUpdateState(adminToken, serverId);
        if (estado) setDatos(estado);
      } catch (error) {
        console.error(error);
      }
    } catch (error) {
      showToast(error.message || "No se pudo revertir", "danger");
    } finally {
      setTrabajando(false);
    }
  }

  if (cargando) {
    return null;
  }

  return (
    <section className="section">
      <div className="section__head">
        <h2 className="section__title">Agente</h2>
        <div className="admin-session__status">
          <span className="status-pill status-pill--active">
            v{datos?.currentVersion || "?"}
          </span>
        </div>
      </div>

      <p>
        {datos?.online ? "Agente en línea" : "Agente offline"}
      </p>

      {intento && (
        <p>
          Última actualización: {textoEstado(intento)}
          {intento.error ? ` — ${intento.error}` : ""}
        </p>
      )}

      <div className="detail-head__actions">
          {datos?.canUpdate && (
            <Button
              variant="primary"
              className="sh-btn--sm"
              disabled={trabajando || actualizando || !datos.online}
              onClick={() => setConfirmando(true)}
            >
              Actualizar a v{datos.availableVersion}
            </Button>
          )}
          {datos?.canRollback && (
            <Button
              variant="ghost"
              className="sh-btn--sm"
              disabled={trabajando || actualizando}
              onClick={() => setRevertiendo(true)}
            >
              Volver a v{datos.rollbackTarget}
            </Button>
          )}
        </div>

      {confirmando && (
        <ConfirmDialog
          title="Actualizar agente"
          message={`Se instalará la versión ${datos.availableVersion}. En Linux el servicio se reinicia solo; en Windows reinicia el agente manualmente. Si no responde en 60 segundos se revierte sola.`}
          confirmLabel="Actualizar"
          loading={trabajando}
          onCancel={() => setConfirmando(false)}
          onConfirm={actualizar}
        />
      )}

      {revertiendo && (
        <ConfirmDialog
          title="Revertir agente"
          message={`Se volverá a la versión ${datos.rollbackTarget} y el servicio se reiniciará.`}
          confirmLabel="Revertir"
          loading={trabajando}
          onCancel={() => setRevertiendo(false)}
          onConfirm={revertir}
        />
      )}
    </section>
  );
}

export default AgentUpdatePanel;
