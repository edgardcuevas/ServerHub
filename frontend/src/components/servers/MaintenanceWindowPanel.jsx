import { useEffect, useState } from "react";
import Button from "../ui/Button";
import Field from "../ui/Field";
import { useToast } from "../ui/toastContext";
import {
  getMaintenanceWindows,
  createMaintenanceWindow,
  deleteMaintenanceWindow
} from "../../services/maintenanceService";

function estadoVentana(window) {
  const ahora = Date.now();
  const inicio = new Date(window.starts_at).getTime();
  const fin = new Date(window.ends_at).getTime();

  if (ahora >= inicio && ahora <= fin) {
    return { label: "Activa", className: "status-pill--active" };
  }

  if (ahora < inicio) {
    return { label: "Programada", className: "" };
  }

  return { label: "Finalizada", className: "status-pill--inactive" };
}

function aIso(valor) {
  if (!valor) return "";

  const fecha = new Date(valor);

  return Number.isNaN(fecha.getTime()) ? "" : fecha.toISOString();
}

function MaintenanceWindowPanel({ serverId }) {
  const [windows, setWindows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);

  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const showToast = useToast();

  async function cargar() {
    try {
      const datos = await getMaintenanceWindows(serverId);

      if (datos?.success) {
        setWindows(datos.windows || []);
      } else {
        setError(datos?.message || "No se pudieron cargar las ventanas");
      }
    } catch (err) {
      console.error(err);
      setError("No se pudieron cargar las ventanas");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelado = false;

    async function consultar() {
      try {
        const datos = await getMaintenanceWindows(serverId);

        if (cancelado) return;

        if (datos?.success) {
          setWindows(datos.windows || []);
        } else {
          setError(datos?.message || "No se pudieron cargar las ventanas");
        }
      } catch (err) {
        if (!cancelado) {
          console.error(err);
          setError("No se pudieron cargar las ventanas");
        }
      } finally {
        if (!cancelado) setLoading(false);
      }
    }

    consultar();

    return () => {
      cancelado = true;
    };
  }, [serverId]);

  async function crear(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);

    try {
      const datos = await createMaintenanceWindow(serverId, {
        startsAt: aIso(startsAt),
        endsAt: aIso(endsAt),
        reason
      });

      if (!datos?.success) {
        setFormError(datos?.message || "No se pudo crear la ventana");
        return;
      }

      setShowForm(false);
      setStartsAt("");
      setEndsAt("");
      setReason("");
      showToast("Ventana de mantenimiento creada");
      await cargar();
    } catch (err) {
      console.error(err);
      setFormError("No se pudo conectar con el servidor");
    } finally {
      setSaving(false);
    }
  }

  async function eliminar(window) {
    try {
      const datos = await deleteMaintenanceWindow(serverId, window.id);

      if (!datos?.success) {
        showToast(datos?.message || "No se pudo eliminar", "danger");
        return;
      }

      showToast("Ventana eliminada");
      await cargar();
    } catch (err) {
      console.error(err);
      showToast("No se pudo conectar con el servidor", "danger");
    }
  }

  return (
    <section className="section">
      <div className="section__head">
        <div>
          <p className="section__eyebrow">Alertas</p>
          <h2 className="section__title">Mantenimiento</h2>
        </div>

        <Button variant="ghost" onClick={() => setShowForm((v) => !v)}>
          {showForm ? "Cancelar" : "Programar ventana"}
        </Button>
      </div>

      <p className="modal__sub">
        Durante una ventana activa el servidor no genera alertas nuevas.
        Las alertas existentes se conservan.
      </p>

      {showForm && (
        <form className="maintenance-form" onSubmit={crear} noValidate>
          {formError && (
            <div className="sh-alert" role="alert">
              {formError}
            </div>
          )}

          <div className="maintenance-form__row">
            <Field
              label="Inicio"
              type="datetime-local"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />

            <Field
              label="Fin"
              type="datetime-local"
              required
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>

          <Field
            label="Motivo (opcional)"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Actualización del sistema"
          />

          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Creando..." : "Crear ventana"}
          </Button>
        </form>
      )}

      {error && (
        <div className="sh-alert" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p className="modal__sub">Cargando ventanas...</p>
      ) : windows.length === 0 ? (
        <div className="empty-state">
          <strong>Sin ventanas</strong>
          No hay mantenimientos programados para este servidor.
        </div>
      ) : (
        <div className="file-list">
          {windows.map((window) => {
            const estado = estadoVentana(window);

            return (
              <div className="file-row" key={window.id}>
                <div className="file-row__info">
                  <span className={`status-pill ${estado.className}`.trim()}>
                    {estado.label}
                  </span>

                  <div className="settings-channel">
                    <span className="file-row__name">
                      {window.reason || "Mantenimiento programado"}
                    </span>
                    <span className="settings-channel__meta">
                      {new Date(window.starts_at).toLocaleString()} →{" "}
                      {new Date(window.ends_at).toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="file-row__actions">
                  <Button
                    variant="ghost"
                    className="sh-btn--sm"
                    onClick={() => eliminar(window)}
                  >
                    Eliminar
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default MaintenanceWindowPanel;
