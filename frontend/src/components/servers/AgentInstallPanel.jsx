import { useState } from "react";
import { createRegistrationKey } from "../../services/registrationKeyService";
import Button from "../ui/Button";
import { useToast } from "../ui/toastContext";

/**
 * Las claves de registro son de un solo uso y vencen en 24 horas.
 * Esta pestana existe para que el administrador pueda volver a
 * generar el comando si cerro el modal de alta sin copiarlo.
 */
function AgentInstallPanel({ serverId }) {

  const [clave, setClave] = useState("");
  const [comando, setComando] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiado, setCopiado] = useState("");

  const showToast = useToast();

  async function generar() {

    setLoading(true);
    setError("");
    setCopiado("");

    try {

      const datos = await createRegistrationKey(serverId);

      if (!datos.success) {
        setError(datos.message || "No se pudo generar el comando");
        return;
      }

      setClave(datos.key.registration_key);
      setComando(datos.install?.command || "");

    } catch (err) {

      console.error(err);
      setError("No se pudo conectar con el servidor");

    } finally {

      setLoading(false);

    }

  }

  async function copiar(texto, tipo) {

    try {

      await navigator.clipboard.writeText(texto);
      setCopiado(tipo);
      showToast("Copiado al portapapeles");
      setTimeout(() => setCopiado(""), 2000);

    } catch (err) {

      console.error(err);
      showToast("No se pudo copiar", "danger");

    }

  }

  return (
    <section className="section">
      <div className="file-manager__toolbar">
        <div>
          <h3>Instalar agente</h3>
          <p className="modal__sub" style={{ marginBottom: 0 }}>
            Genera un comando nuevo para instalar o reinstalar el agente en
            este servidor.
          </p>
        </div>
        <Button variant="primary" onClick={generar} disabled={loading}>
          {loading ? "Generando..." : "Generar comando"}
        </Button>
      </div>

      {error && (
        <div className="sh-alert" role="alert">
          {error}
        </div>
      )}

      {comando && (
        <>
          <p className="modal__hint">
            Ejecútalo en el servidor con una sesión de administrador. La clave
            vence en 24 horas y se usa una sola vez.
          </p>
          <pre className="code-block">{comando}</pre>
          <Button
            variant="ghost"
            onClick={() => copiar(comando, "comando")}
          >
            {copiado === "comando" ? "Copiado" : "Copiar comando"}
          </Button>
        </>
      )}

      {!comando && clave && (
        <div className="key-box">
          <span className="key-box__value">{clave}</span>
          <Button variant="ghost" onClick={() => copiar(clave, "clave")}>
            {copiado === "clave" ? "Copiado" : "Copiar"}
          </Button>
        </div>
      )}
    </section>
  );

}

export default AgentInstallPanel;
