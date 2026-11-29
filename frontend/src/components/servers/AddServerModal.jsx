import { useState } from "react";
import { createServer } from "../../services/serverService";
import { createRegistrationKey } from "../../services/registrationKeyService";
import Field from "../ui/Field";
import Button from "../ui/Button";
import { useToast } from "../ui/toastContext";

function AddServerModal({ onClose, onCreated }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [registrationKey, setRegistrationKey] = useState(null);
  const [installCommand, setInstallCommand] = useState("");
  const [copied, setCopied] = useState("");
  const showToast = useToast();

  async function crearServidor(e) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const datos = await createServer({ name, description, adminPassword });

      if (!datos.success) {
        setError(datos.message || "No se pudo crear el servidor");
        return;
      }

      onCreated();

      const keyDatos = await createRegistrationKey(
        datos.server.id
      );

      if (keyDatos.success) {
        setRegistrationKey(keyDatos.key.registration_key);
        setInstallCommand(keyDatos.install?.command || "");
      } else {
        onClose();
      }
    } catch (error) {
      console.error(error);
      setError("No se pudo conectar con el servidor");
    } finally {
      setLoading(false);
    }
  }

  async function copiar(texto, tipo) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopied(tipo);
      showToast("Copiado al portapapeles");
      setTimeout(() => setCopied(""), 2000);
    } catch (error) {
      console.error(error);
      showToast("No se pudo copiar", "danger");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {!registrationKey ? (
          <>
            <h3 className="modal__title">Agregar servidor</h3>
            <p className="modal__sub">
              Regístralo aquí y te daremos un comando para instalarlo.
            </p>

            <form onSubmit={crearServidor} noValidate>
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

              <Field
                label="Clave administrativa"
                type="password"
                required
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
              />
              <p className="modal__hint">
                Esta clave protege acciones administrativas sobre el servidor. Guárdala en un lugar seguro.
              </p>

              <div className="modal__actions">
                <Button type="button" variant="ghost" onClick={onClose}>
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" disabled={loading}>
                  {loading ? "Creando..." : "Crear servidor"}
                </Button>
              </div>
            </form>
          </>
        ) : (
          <>
            <h3 className="modal__title">Servidor creado</h3>
            <p className="modal__sub">
              Copia este comando y ejecútalo en tu servidor con una sesión de
              administrador. Instala el agente y lo vincula solo.
            </p>

            {installCommand ? (
              <>
                <pre className="code-block">{installCommand}</pre>
                <Button
                  type="button"
                  variant="primary"
                  className="sh-btn--block"
                  onClick={() => copiar(installCommand, "command")}
                >
                  {copied === "command" ? "Copiado" : "Copiar comando"}
                </Button>
              </>
            ) : (
              <div className="sh-alert">
                No se pudo preparar el comando automático. Usa la clave de
                abajo con la instalación manual.
              </div>
            )}

            <p className="modal__hint">
              La clave vence en 24 horas y se usa una sola vez.
            </p>

            <details className="install-manual">
              <summary>Instalación manual</summary>
              <p className="modal__hint">
                Para Windows o si prefieres ejecutar el instalador a mano,
                usa esta clave:
              </p>
              <div className="key-box">
                <span className="key-box__value">{registrationKey}</span>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => copiar(registrationKey, "key")}
                >
                  {copied === "key" ? "Copiado" : "Copiar"}
                </Button>
              </div>
            </details>

            <div className="modal__actions">
              <Button
                type="button"
                variant="primary"
                className="sh-btn--block"
                onClick={onClose}
              >
                Listo
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default AddServerModal;
