import { useState } from "react";
import { updateServer } from "../../services/serverService";
import { useToast } from "../ui/toastContext";
import Field from "../ui/Field";
import Button from "../ui/Button";

function EditServerModal({ server, onClose, onUpdated }) {
  const [name, setName] = useState(server.name || "");
  const [description, setDescription] = useState(server.description || "");
  const [cpuThreshold, setCpuThreshold] = useState(
    server.cpu_threshold ?? 90
  );
  const [ramThreshold, setRamThreshold] = useState(
    server.ram_threshold ?? 90
  );
  const [diskThreshold, setDiskThreshold] = useState(
    server.disk_threshold ?? 90
  );
  const [publicIp, setPublicIp] = useState(
    server.public_ip || ""
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const showToast = useToast();

  async function guardarCambios(e) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const datos = await updateServer(server.id, {
        name,
        description,
        status: server.status,
        cpuThreshold: Number(cpuThreshold),
        ramThreshold: Number(ramThreshold),
        diskThreshold: Number(diskThreshold)
      });

      if (!datos.success) {
        setError(datos.message || "No se pudo actualizar el servidor");
        return;
      }

      onUpdated();
      showToast("Servidor actualizado");
      onClose();
    } catch (error) {
      console.error(error);
      setError("No se pudo conectar con el servidor");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal__title">Editar servidor</h3>
        <p className="modal__sub">
          Actualiza el nombre, la descripción o los umbrales de alerta.
        </p>

        <form onSubmit={guardarCambios} noValidate>
          {error && (
            <div className="sh-alert" role="alert">
              {error}
            </div>
          )}

          <Field
            label="Nombre"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <Field
            label="Descripción (opcional)"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <p className="section__eyebrow">Umbrales de alerta (%)</p>

          <div className="maintenance-form__row">
            <Field
              label="CPU"
              type="number"
              min="1"
              max="100"
              value={cpuThreshold}
              onChange={(e) => setCpuThreshold(e.target.value)}
            />

            <Field
              label="RAM"
              type="number"
              min="1"
              max="100"
              value={ramThreshold}
              onChange={(e) => setRamThreshold(e.target.value)}
            />

            <Field
              label="Disco"
              type="number"
              min="1"
              max="100"
              value={diskThreshold}
              onChange={(e) => setDiskThreshold(e.target.value)}
            />
          </div>

          <div className="modal__actions">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={loading}>
              {loading ? "Guardando..." : "Guardar cambios"}
            </Button>
          </div>
          <Field
            label="IP publica (opcional)"
            type="text"
            value={publicIp}
            onChange={(e) => setPublicIp(e.target.value)}
          />
        </form>
      </div>
    </div>
  );
}

export default EditServerModal;