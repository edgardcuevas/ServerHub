import {
  useCallback,
  useEffect,
  useRef,
  useState
} from "react";
import {
  getApplications,
  getApplicationEvents
} from "../../services/applicationService.js";
import {
  createDatabase,
  createDatabaseBackup,
  connectApplicationToDatabase,
  databaseAction,
  disconnectApplicationFromDatabase,
  getDatabaseApplications,
  getDatabaseBackups,
  getDatabases,
  removeDatabase,
  requestDatabaseBackupDownload,
  restoreDatabaseBackup,
  retryDatabase
} from "../../services/databaseService.js";
import {
  downloadStream,
  waitForCommand
} from "../../services/fileService.js";
import Button from "../ui/Button";

const WAIT_OPTIONS = {
  intervalMs: 2000,
  timeoutMs: 60 * 60 * 1000
};

function DatabasePanel({ serverId, adminToken }) {
  const [databases, setDatabases] = useState([]);
  const [applications, setApplications] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [backups, setBackups] = useState([]);
  const [connections, setConnections] = useState([]);
  const [form, setForm] = useState({
    name: "",
    version: "17",
    memoryLimit: "512m"
  });
  const [applicationId, setApplicationId] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [credentials, setCredentials] = useState(null);
  const [working, setWorking] = useState(false);
  const [activeCommandId, setActiveCommandId] = useState(null);
  const [operationEvents, setOperationEvents] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const eventCursor = useRef(0);

  const selected =
    databases.find(
      database => String(database.id) === String(selectedId)
    ) || null;

  const load = useCallback(async () => {
    const [databaseResponse, appResponse] =
      await Promise.all([
        getDatabases(adminToken, serverId),
        getApplications(adminToken, serverId)
      ]);
    setDatabases(databaseResponse.databases || []);
    setApplications(appResponse.applications || []);
  }, [adminToken, serverId]);

  const loadDetails = useCallback(async () => {
    if (!selectedId) {
      setBackups([]);
      setConnections([]);
      return;
    }
    const [backupResponse, connectionResponse] =
      await Promise.all([
        getDatabaseBackups(
          adminToken,
          serverId,
          selectedId
        ),
        getDatabaseApplications(
          adminToken,
          serverId,
          selectedId
        )
      ]);
    setBackups(backupResponse.backups || []);
    setConnections(connectionResponse.applications || []);
  }, [adminToken, serverId, selectedId]);

  const refresh = useCallback(async () => {
    try {
      await Promise.all([load(), loadDetails()]);
      setError("");
    } catch (failure) {
      setError(
        failure.message ||
          "No se pudieron cargar las bases de datos"
      );
    }
  }, [load, loadDetails]);

  useEffect(() => {
    const initialLoad = setTimeout(refresh, 0);
    const interval = setInterval(refresh, 3000);
    return () => {
      clearTimeout(initialLoad);
      clearInterval(interval);
    };
  }, [refresh]);

  useEffect(() => {
    if (!activeCommandId) return undefined;
    let active = true;
    async function pollEvents() {
      try {
        const result = await getApplicationEvents(
          adminToken,
          serverId,
          activeCommandId,
          eventCursor.current
        );
        if (!active || !result?.success) return;
        if (result.events?.length) {
          setOperationEvents(current => [
            ...current,
            ...result.events
          ]);
        }
        eventCursor.current =
          result.nextSeq || eventCursor.current;
      } catch {
        if (active) {
          setError(
            "No se pudieron consultar los eventos de la operación."
          );
        }
      }
    }
    pollEvents();
    const interval = setInterval(pollEvents, 1000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeCommandId, adminToken, serverId]);

  async function runCommand(commandId) {
    setOperationEvents([]);
    eventCursor.current = 0;
    setActiveCommandId(commandId);
    try {
      await waitForCommand(
        adminToken,
        serverId,
        commandId,
        WAIT_OPTIONS
      );
      await refresh();
    } finally {
      setActiveCommandId(null);
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await createDatabase(
        adminToken,
        serverId,
        form
      );
      setCredentials({
        name: result.database.name,
        password: result.password,
        connectionString: result.connectionString
      });
      setSelectedId(result.database.id);
      setForm({
        name: "",
        version: "17",
        memoryLimit: "512m"
      });
      await runCommand(result.commandId);
      setNotice("PostgreSQL quedó listo.");
    } catch (failure) {
      setError(failure.message || "No se pudo crear PostgreSQL");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleAction(action) {
    if (!selected) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await databaseAction(
        adminToken,
        serverId,
        selected.id,
        action
      );
      await runCommand(result.commandId);
      setNotice(`Acción ${action.toLowerCase()} completada.`);
    } catch (failure) {
      setError(failure.message || "Falló la operación");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleRetry() {
    if (!selected) return;
    setWorking(true);
    setError("");
    try {
      const result = await retryDatabase(
        adminToken,
        serverId,
        selected.id
      );
      await runCommand(result.commandId);
      setNotice("La base de datos quedó lista.");
    } catch (failure) {
      setError(failure.message || "No se pudo reintentar");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleBackup() {
    if (!selected) return;
    setWorking(true);
    setError("");
    try {
      const result = await createDatabaseBackup(
        adminToken,
        serverId,
        selected.id
      );
      await runCommand(result.commandId);
      setNotice("Backup creado en el servidor.");
    } catch (failure) {
      setError(failure.message || "No se pudo crear el backup");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleDownload(backup) {
    setWorking(true);
    setError("");
    try {
      const transfer =
        await requestDatabaseBackupDownload(
          adminToken,
          serverId,
          selected.id,
          backup.id
        );
      const result = await downloadStream(
        adminToken,
        transfer.transferId
      );
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.fileName || backup.file_name;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setError(failure.message || "No se pudo descargar el backup");
    } finally {
      setWorking(false);
    }
  }

  async function handleRestore(backup) {
    if (!selected) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await restoreDatabaseBackup(
        adminToken,
        serverId,
        selected.id,
        backup.id,
        confirmation
      );
      setConfirmation("");
      await runCommand(result.commandId);
      setNotice(
        "Restauración completada. Las conexiones activas pudieron reiniciarse."
      );
    } catch (failure) {
      setError(failure.message || "No se pudo restaurar el backup");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleConnect() {
    if (!selected || !applicationId) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await connectApplicationToDatabase(
        adminToken,
        serverId,
        selected.id,
        applicationId
      );
      await runCommand(result.commandId);
      setApplicationId("");
      setNotice(
        `Conexión preparada. Redespliega la aplicación para aplicar ${result.envKey}.`
      );
    } catch (failure) {
      setError(failure.message || "No se pudo conectar la aplicación");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleDisconnect(application) {
    setWorking(true);
    setError("");
    try {
      const result = await disconnectApplicationFromDatabase(
        adminToken,
        serverId,
        selected.id,
        application.application_id
      );
      await runCommand(result.commandId);
      setNotice(
        "Aplicación desconectada. Redespliega para retirar su variable de conexión."
      );
    } catch (failure) {
      setError(failure.message || "No se pudo desconectar");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function handleRemove() {
    if (!selected) return;
    setWorking(true);
    setError("");
    try {
      const result = await removeDatabase(
        adminToken,
        serverId,
        selected.id,
        confirmation
      );
      setConfirmation("");
      await runCommand(result.commandId);
      setSelectedId(null);
      setCredentials(null);
      setNotice("Instancia y datos eliminados.");
    } catch (failure) {
      setError(failure.message || "No se pudo eliminar la instancia");
      await refresh();
    } finally {
      setWorking(false);
    }
  }

  async function copyCredentials(value) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("Copiado al portapapeles.");
    } catch {
      setError("No se pudo acceder al portapapeles; copia el texto manualmente.");
    }
  }

  const availableApplications = applications.filter(
    application =>
      application.status === "RUNNING" &&
      application.source_type !== "COMPOSE" &&
      !connections.some(
        connection =>
          Number(connection.application_id) ===
          Number(application.id)
      )
  );

  return (
    <section className="database-panel">
      <header className="database-panel__header">
        <div>
          <p className="section__eyebrow">PostgreSQL</p>
          <h3>Bases de datos gestionadas</h3>
          <p>
            Instancias privadas en Docker. No se publican puertos del servidor.
          </p>
        </div>
      </header>

      {error && (
        <p className="database-panel__message database-panel__message--error">
          {error}
        </p>
      )}
      {notice && (
        <p className="database-panel__message">{notice}</p>
      )}

      {credentials && (
        <aside className="database-panel__credentials">
          <strong>Guarda estas credenciales ahora</strong>
          <p>La contraseña solo se muestra al crear la instancia.</p>
          <label>
            Cadena de conexión
            <textarea
              readOnly
              value={credentials.connectionString}
              rows={2}
            />
          </label>
          <Button
            variant="ghost"
            onClick={() =>
              copyCredentials(credentials.connectionString)
            }
          >
            Copiar cadena
          </Button>
          <Button
            variant="ghost"
            onClick={() => setCredentials(null)}
          >
            Ocultar
          </Button>
        </aside>
      )}

      <div className="database-panel__layout">
        <div>
          <form
            className="database-panel__form"
            onSubmit={handleCreate}
          >
            <h4>Crear instancia PostgreSQL</h4>
            <label>
              Nombre
              <input
                required
                maxLength={80}
                value={form.name}
                onChange={event =>
                  setForm({
                    ...form,
                    name: event.target.value
                  })
                }
              />
            </label>
            <label>
              Versión
              <select
                value={form.version}
                onChange={event =>
                  setForm({
                    ...form,
                    version: event.target.value
                  })
                }
              >
                <option value="17">PostgreSQL 17</option>
                <option value="16">PostgreSQL 16</option>
              </select>
            </label>
            <label>
              Límite de memoria
              <select
                value={form.memoryLimit}
                onChange={event =>
                  setForm({
                    ...form,
                    memoryLimit: event.target.value
                  })
                }
              >
                <option value="256m">256 MB</option>
                <option value="512m">512 MB</option>
                <option value="1g">1 GB</option>
                <option value="2g">2 GB</option>
              </select>
            </label>
            <Button type="submit" disabled={working}>
              Crear base de datos
            </Button>
          </form>

          <div className="database-panel__list">
            <h4>Instancias</h4>
            {databases.length === 0 && (
              <p>Aún no hay bases de datos gestionadas.</p>
            )}
            {databases.map(database => (
              <button
                key={database.id}
                type="button"
                className={`database-panel__item${
                  String(selectedId) === String(database.id)
                    ? " database-panel__item--selected"
                    : ""
                }`}
                onClick={() => {
                  setSelectedId(database.id);
                  setConfirmation("");
                }}
              >
                <span>
                  <strong>{database.name}</strong>
                  <small>
                    PostgreSQL {database.version} · {database.memory_limit}
                  </small>
                </span>
                <span className={`database-panel__status database-panel__status--${database.status.toLowerCase()}`}>
                  {database.status}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="database-panel__details">
          {!selected && (
            <p>Selecciona una instancia para ver sus operaciones.</p>
          )}
          {selected && (
            <>
              <h4>{selected.name}</h4>
              <p>
                Base: <code>{selected.database_name}</code> · Usuario:{" "}
                <code>{selected.database_user}</code>
              </p>
              <p>
                {selected.connected_applications} aplicaciones conectadas ·{" "}
                {selected.backup_count} backups
              </p>
              <div className="database-panel__actions">
                {selected.status === "RUNNING" && (
                  <>
                    <Button
                      variant="ghost"
                      disabled={working}
                      onClick={() => handleAction("STOP")}
                    >
                      Detener
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={working}
                      onClick={() => handleAction("RESTART")}
                    >
                      Reiniciar
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={working}
                      onClick={handleBackup}
                    >
                      Crear backup
                    </Button>
                  </>
                )}
                {selected.status === "STOPPED" && (
                  <Button
                    disabled={working}
                    onClick={() => handleAction("START")}
                  >
                    Iniciar
                  </Button>
                )}
                {selected.status === "FAILED" && (
                  <Button
                    disabled={working}
                    onClick={handleRetry}
                  >
                    Reintentar
                  </Button>
                )}
              </div>

              {operationEvents.length > 0 && (
                <div
                  className="database-panel__events"
                  aria-live="polite"
                >
                  <strong>Registro de operación</strong>
                  {operationEvents.map(event => (
                    <p
                      key={event.seq}
                      className={
                        event.stream === "stderr"
                          ? "database-panel__event--error"
                          : ""
                      }
                    >
                      {event.message}
                    </p>
                  ))}
                </div>
              )}

              <div className="database-panel__connections">
                <h5>Conectar aplicación</h5>
                <p>
                  Disponible inicialmente para contenedores Docker no Compose.
                  Después de conectar, redespliega la aplicación.
                </p>
                <div className="database-panel__inline">
                  <select
                    value={applicationId}
                    onChange={event =>
                      setApplicationId(event.target.value)
                    }
                  >
                    <option value="">Selecciona una aplicación</option>
                    {availableApplications.map(application => (
                      <option
                        key={application.id}
                        value={application.id}
                      >
                        {application.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    disabled={
                      working ||
                      selected.status !== "RUNNING" ||
                      !applicationId
                    }
                    onClick={handleConnect}
                  >
                    Conectar
                  </Button>
                </div>
                {connections.map(connection => (
                  <div
                    key={connection.application_id}
                    className="database-panel__connection"
                  >
                    <span>
                      {connection.name} · {connection.status}
                    </span>
                    <Button
                      variant="ghost"
                      disabled={working}
                      onClick={() =>
                        handleDisconnect(connection)
                      }
                    >
                      Desconectar
                    </Button>
                  </div>
                ))}
              </div>

              <div className="database-panel__backups">
                <h5>Backups locales</h5>
                <p>
                  Se almacenan en el servidor. Descárgalos para conservar una
                  copia externa.
                </p>
                {backups.map(backup => (
                  <div
                    key={backup.id}
                    className="database-panel__backup"
                  >
                    <span>
                      {backup.file_name} · {backup.status}
                    </span>
                    {backup.status === "COMPLETED" && (
                      <>
                        <Button
                          variant="ghost"
                          disabled={working}
                          onClick={() => handleDownload(backup)}
                        >
                          Descargar
                        </Button>
                        <div className="database-panel__restore">
                          <label>
                            Para restaurar, escribe {selected.name}
                            <input
                              value={confirmation}
                              onChange={event =>
                                setConfirmation(event.target.value)
                              }
                            />
                          </label>
                          <Button
                            variant="ghost"
                            disabled={
                              working ||
                              confirmation !== selected.name
                            }
                            onClick={() => handleRestore(backup)}
                          >
                            Restaurar backup
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>

              <div className="database-panel__delete">
                <h5>Eliminar instancia y todos sus datos</h5>
                <label>
                  Escribe {selected.name} para confirmar
                  <input
                    value={confirmation}
                    onChange={event =>
                      setConfirmation(event.target.value)
                    }
                  />
                </label>
                <Button
                  variant="danger"
                  className="database-panel__delete-button"
                  disabled={
                    working ||
                    confirmation !== selected.name ||
                    selected.connected_applications > 0
                  }
                  onClick={handleRemove}
                >
                  Eliminar definitivamente
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export default DatabasePanel;
