import { useEffect, useState } from "react";
import { useParams, useNavigate, Navigate, Link } from "react-router-dom";
import { getServerById } from "../services/serverService";
import {
  getStoredAdminSession,
  clearStoredAdminSession,
  logoutAdminSession
} from "../services/adminSessionService";
import AppShell from "../components/layout/AppShell";
import Button from "../components/ui/Button";
import StatusDot from "../components/ui/StatusDot";
import { useToast } from "../components/ui/toastContext";
import FileManager from "../components/servers/FileManager";
import ServiceManager from "../components/servers/ServiceManager";
import ProcessManager from "../components/servers/ProcessManager";
import SystemActions from "../components/servers/SystemActions";
import TechnologyPanel from "../components/servers/TechnologyPanel";
import ServerPreparationPanel from "../components/servers/ServerPreparationPanel";
import AgentInstallPanel from "../components/servers/AgentInstallPanel";
import ApplicationPanel from "../components/servers/ApplicationPanel";
import DatabasePanel from "../components/servers/DatabasePanel";

function formatearRestante(ms) {
  const totalSegundos = Math.max(0, Math.floor(ms / 1000));
  const minutos = Math.floor(totalSegundos / 60);
  const segundos = totalSegundos % 60;
  return `${minutos}:${segundos.toString().padStart(2, "0")}`;
}

const TABS = [
  { id: "sistema", label: "Sistema" },
  { id: "instalacion", label: "Instalación" },
  { id: "preparacion", label: "Preparación" },
  { id: "aplicaciones", label: "Aplicaciones" },
  { id: "bases-datos", label: "Bases de datos" },
  { id: "servicios", label: "Servicios" },
  { id: "procesos", label: "Procesos" },
  { id: "archivos", label: "Archivos" },
  { id: "tecnologias", label: "Tecnologías" }
];

function ServerAdmin() {
  const { id } = useParams();
  const navigate = useNavigate();
  const showToast = useToast();

  const [session] = useState(() => getStoredAdminSession(id));
  const [server, setServer] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [activeTab, setActiveTab] = useState("sistema");

  useEffect(() => {

    async function cargarServidor() {
      try {
        const datos = await getServerById(id);
        if (datos.success) setServer(datos.server);
      } catch (error) {
        console.error(error);
      }
    }

    cargarServidor();

  }, [id]);

  useEffect(() => {

    if (!session) return;

    function tick() {
      const restante = new Date(session.expiresAt).getTime() - Date.now();

      if (restante <= 0) {
        clearStoredAdminSession(id);
        showToast("La sesión administrativa expiró", "danger");
        navigate(`/servers/${id}`);
        return;
      }

      setRemaining(restante);
    }

    tick();
    const intervalo = setInterval(tick, 1000);

    return () => clearInterval(intervalo);

  }, [session, id, navigate, showToast]);

  async function cerrarSesion() {

    try {

      await logoutAdminSession(id, session.token);

    } catch (error) {

      console.error(error);

    } finally {

      clearStoredAdminSession(id);
      showToast("Sesión administrativa cerrada");
      navigate(`/servers/${id}`);

    }

  }

  if (!session) {
    return <Navigate to={`/servers/${id}`} replace />;
  }

  return (
    <AppShell>
      <Link to={`/servers/${id}`} className="back-link">
        ← Volver a {server?.name || "el servidor"}
      </Link>

      <section className="section detail-head">
        <div>
          <p className="section__eyebrow">Panel administrativo</p>
          <h2 className="detail-head__name">{server?.name || "Cargando..."}</h2>
        </div>

        <div className="detail-head__actions">
          <div className="admin-session__status">
            <StatusDot active />
            Expira en {formatearRestante(remaining)}
          </div>
          <Button variant="ghost" onClick={cerrarSesion}>
            Cerrar sesión
          </Button>
        </div>
      </section>

      <div className="admin-panel">
        <div className="admin-panel__tabs">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`admin-tab${activeTab === tab.id ? " admin-tab--active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

                <div className="admin-panel__content">
          <div key={activeTab} className="admin-panel__pane">
            {activeTab === "sistema" && <SystemActions serverId={id} adminToken={session.token} />}
            {activeTab === "instalacion" && <AgentInstallPanel serverId={id} />}
            {activeTab === "preparacion" && (
              <ServerPreparationPanel serverId={id} adminToken={session.token} />
            )}
            {activeTab === "aplicaciones" && (
              <ApplicationPanel serverId={id} adminToken={session.token} />
            )}
            {activeTab === "bases-datos" && (
              <DatabasePanel serverId={id} adminToken={session.token} />
            )}
            {activeTab === "servicios" && <ServiceManager serverId={id} adminToken={session.token} />}
            {activeTab === "procesos" && <ProcessManager serverId={id} adminToken={session.token} />}
            {activeTab === "archivos" && <FileManager serverId={id} adminToken={session.token} />}
            {activeTab === "tecnologias" && <TechnologyPanel serverId={id} adminToken={session.token} />}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default ServerAdmin;