import { useEffect, useState } from "react";
import { waitForCommand } from "../../services/fileService";
import { listServices, restartService, startService, stopService } from "../../services/serviceService";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import ServiceDetailsModal from "./ServiceDetailsModal";
import StatusDot from "../ui/StatusDot";
import { useToast } from "../ui/toastContext";

async function obtenerServicios(adminToken, serverId) {
  const datos = await listServices(adminToken, serverId);

  if (!datos.success) throw new Error(datos.message || "No se pudo listar los servicios");

  const resultado = await waitForCommand(adminToken, serverId, datos.command.id);

  return resultado.services || [];
}

function estaActivo(service) {
  if (service.active) {
    return service.active.toLowerCase() === "active";
  }
  return String(service.status || "").toUpperCase() === "RUNNING";
}

function ServiceManager({ serverId, adminToken }) {

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [working, setWorking] = useState(null);
  const [confirmingStop, setConfirmingStop] = useState(null);
  const [confirmingRestart, setConfirmingRestart] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [detalleServicio, setDetalleServicio] = useState(null);

  const showToast = useToast();

  async function cargar() {

    setLoading(true);
    setError("");

    try {

      setServices(await obtenerServicios(adminToken, serverId));

    } catch (err) {

      console.error(err);
      setError(err.message || "No se pudo listar los servicios");

    } finally {

      setLoading(false);

    }

  }

  // La carga inicial vive dentro del efecto para no encadenar renders al montar.
  useEffect(() => {
    let cancelado = false;

    async function cargarInicial() {
      let fallo = null;

      try {

        const lista = await obtenerServicios(adminToken, serverId);

        if (!cancelado) setServices(lista);

      } catch (err) {

        fallo = err;

      } finally {

        if (!cancelado) setLoading(false);

      }

      if (fallo && !cancelado) {
        console.error(fallo);
        setError(fallo.message || "No se pudo listar los servicios");
      }
    }

    cargarInicial();

    return () => {
      cancelado = true;
    };
  }, [adminToken, serverId]);

  async function ejecutarAccion(serviceName, accion) {

    setWorking(serviceName);

    try {

      const funcion =
        accion === "start" ? startService :
        accion === "stop" ? stopService :
        restartService;

      const datos = await funcion(adminToken, serverId, serviceName);

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast(
        accion === "start" ? "Servicio iniciado" :
        accion === "stop" ? "Servicio detenido" :
        "Servicio reiniciado"
      );

      setConfirmingStop(null);
      setConfirmingRestart(null);
      cargar();

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo completar la acción", "danger");

    } finally {

      setWorking(null);

    }

  }

  const serviciosFiltrados = services
  .filter((s) => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
  .filter((s) => {
    if (statusFilter === "all") return true;
    const activo = estaActivo(s);
    return statusFilter === "active" ? activo : !activo;
  });

  return (
        <section className="section">
      <div className="section__head">
        <h2 className="section__title">Servicios</h2>
        <Button variant="ghost" className="sh-btn--sm" onClick={cargar} disabled={loading}>
          Refrescar
        </Button>
      </div>

      <div className="file-manager__search">
        <input
          type="text"
          className="sh-field__input"
          placeholder="Buscar servicio..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      <div className="filter-pills">
  <button
    type="button"
    className={`filter-pill${statusFilter === "all" ? " filter-pill--active" : ""}`}
    onClick={() => setStatusFilter("all")}
  >
    Todos
  </button>
  <button
    type="button"
    className={`filter-pill${statusFilter === "active" ? " filter-pill--active" : ""}`}
    onClick={() => setStatusFilter("active")}
  >
    Activos
  </button>
  <button
    type="button"
    className={`filter-pill${statusFilter === "inactive" ? " filter-pill--active" : ""}`}
    onClick={() => setStatusFilter("inactive")}
  >
    Inactivos
  </button>
</div>

      {error && <div className="sh-alert" role="alert">{error}</div>}

      {loading ? (
        <p className="modal__sub" style={{ marginBottom: 0 }}>Cargando...</p>
      ) : serviciosFiltrados.length === 0 ? (
        <div className="empty-state">
          <strong>{searchTerm ? "Sin resultados" : "Sin servicios"}</strong>
          {searchTerm
            ? "No encontramos servicios que coincidan con la búsqueda."
            : "No se encontraron servicios."}
        </div>
      ) : (
        <div className="file-list file-list--scroll">
          {serviciosFiltrados.map((service) => {
            const activo = estaActivo(service);
            const enAccion = working === service.name;

            return (
              <div className="file-row" key={service.name}>
                <div className="file-row__info">
                  <StatusDot active={activo} />
                  <span className="file-row__name">{service.name}</span>
                  <span className={`status-pill${activo ? " status-pill--active" : " status-pill--inactive"}`}> {activo ? "Activo" : "Inactivo"}</span>
                </div>

                <div className="file-row__actions">
                  <Button
                    variant="ghost"
                    className="sh-btn--sm"
                    onClick={() => setDetalleServicio(service)}
                    disabled={!!working}
                  >
                    Detalles
                  </Button>
                  {activo ? (
                    <Button
                      variant="ghost"
                      className="sh-btn--sm"
                      onClick={() => setConfirmingStop(service)}
                      disabled={!!working}
                    >
                      Detener
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      className="sh-btn--sm"
                      onClick={() => ejecutarAccion(service.name, "start")}
                      disabled={!!working}
                    >
                      {enAccion ? "Iniciando..." : "Iniciar"}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="sh-btn--sm"
                    onClick={() => setConfirmingRestart(service)}
                    disabled={!!working}
                  >
                    Reiniciar
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmingStop && (
        <ConfirmDialog
          title="Detener servicio"
          message={`¿Seguro que querés detener "${confirmingStop.name}"?`}
          confirmLabel="Detener"
          loading={working === confirmingStop.name}
          onCancel={() => setConfirmingStop(null)}
          onConfirm={() => ejecutarAccion(confirmingStop.name, "stop")}
        />
      )}

            {confirmingRestart && (
        <ConfirmDialog
          title="Reiniciar servicio"
          message={`¿Seguro que querés reiniciar "${confirmingRestart.name}"?`}
          confirmLabel="Reiniciar"
          loading={working === confirmingRestart.name}
          onCancel={() => setConfirmingRestart(null)}
          onConfirm={() => ejecutarAccion(confirmingRestart.name, "restart")}
        />
      )}

      {detalleServicio && (
        <ServiceDetailsModal
          serverId={serverId}
          adminToken={adminToken}
          service={detalleServicio}
          onClose={() => setDetalleServicio(null)}
          onCambio={cargar}
        />
      )}
    </section>
  );
}

export default ServiceManager;