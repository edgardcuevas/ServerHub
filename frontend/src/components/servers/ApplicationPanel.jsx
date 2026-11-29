import {
  useEffect,
  useRef,
  useState
} from "react";
import {
  applicationAction,
  createApplication,
  deployApplication,
  getApplicationCommandState,
  getApplications,
  getApplicationEvents,
  getApplicationDeployments
} from "../../services/applicationService";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useToast } from "../ui/toastContext";

function ApplicationPanel({
  serverId,
  adminToken
}) {
  const showToast =
    useToast();
  const [applications, setApplications] =
    useState([]);
  const [deployments, setDeployments] =
    useState([]);
  const [selected, setSelected] =
    useState(null);
  const [error, setError] =
    useState("");
  const [working, setWorking] =
    useState(false);
  const [confirmRemove, setConfirmRemove] =
    useState(null);
  const [activeCommandId, setActiveCommandId] =
    useState(null);
  const [activeCommandKind, setActiveCommandKind] =
    useState("");
  const [activeCommandApplicationId, setActiveCommandApplicationId] =
    useState(null);
  const [deployKey, setDeployKey] =
    useState(null);
  const [logs, setLogs] =
    useState([]);
  const eventCursor =
    useRef(0);
  const [form, setForm] =
    useState({
      name: "",
      sourceType: "IMAGE",
      source: "",
      branch: "",
      internalPort: "",
      memoryLimit: "",
      healthcheck: ""
    });

  async function load() {
    try {
      const response =
        await getApplications(
          adminToken,
          serverId
        );
      setApplications(
        response.applications || []
      );
      setError("");
    } catch (failure) {
      setError(
        failure.message ||
          "No se pudieron cargar las aplicaciones"
      );
    }
  }

  useEffect(() => {
    let active = true;

    getApplications(
      adminToken,
      serverId
    )
      .then((response) => {
        if (!active) return;
        setApplications(
          response.applications || []
        );
        setError("");
      })
      .catch((failure) => {
        if (!active) return;
        setError(
          failure.message ||
            "No se pudieron cargar las aplicaciones"
        );
      });

    return () => {
      active = false;
    };
  }, [serverId, adminToken]);

  useEffect(() => {
    if (!activeCommandId) return undefined;

    let active = true;
    let inFlight = false;

    async function pollCommand() {
      if (inFlight) return;
      inFlight = true;

      try {
        const [eventsResponse, stateResponse] =
          await Promise.all([
            getApplicationEvents(
              adminToken,
              serverId,
              activeCommandId,
              eventCursor.current
            ),
            getApplicationCommandState(
              adminToken,
              serverId,
              activeCommandId
            )
          ]);

        if (!active) return;

        const events =
          eventsResponse.events || [];

        if (events.length > 0) {
          setLogs((previous) =>
            [...previous, ...events].slice(-500)
          );
          eventCursor.current =
            eventsResponse.nextSeq ??
            eventCursor.current;
        }

        const status =
          stateResponse.command?.status;

        if (
          status === "COMPLETED" ||
          status === "FAILED"
        ) {
          if (
            activeCommandKind ===
              "DEPLOY_KEY"
          ) {
            if (status === "COMPLETED") {
              const publicKey =
                stateResponse.command
                  ?.result?.publicKey;

              if (publicKey) {
                setDeployKey({
                  applicationId:
                    activeCommandApplicationId,
                  publicKey
                });
              } else {
                setError(
                  "El agente completó la operación, pero no devolvió la clave pública"
                );
              }
            } else {
              setError(
                stateResponse.command
                  ?.result?.error ||
                  "No se pudo generar la deploy key"
              );
            }
          }

          setActiveCommandId(null);
          setActiveCommandKind("");
          setActiveCommandApplicationId(null);
          const applicationsResponse =
            await getApplications(
              adminToken,
              serverId
            );
          if (active) {
            setApplications(
              applicationsResponse.applications || []
            );
          }
        }
      } catch (failure) {
        if (active) {
          setError(
            failure.message ||
              "No se pudo consultar el progreso"
          );
        }
      } finally {
        inFlight = false;
      }
    }

    const timer =
      setInterval(pollCommand, 2000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [
    activeCommandId,
    activeCommandKind,
    activeCommandApplicationId,
    adminToken,
    serverId
  ]);

  async function choose(application) {
    setSelected(application);
    const response =
      await getApplicationDeployments(
        adminToken,
        serverId,
        application.id
      );
    setDeployments(
      response.deployments || []
    );
  }

  async function submit(event) {
    event.preventDefault();
    setWorking(true);

    try {
      const data =
        await createApplication(
          adminToken,
          serverId,
          {
            name:
              form.name,
            sourceType: form.sourceType,
            source:
              form.source,
            branch:
              form.branch || null,
            internalPort:
              form.internalPort
                ? Number(
                    form.internalPort
                  )
                : null,
            memoryLimit:
              form.memoryLimit ||
              null,
            healthcheck:
              form.healthcheck.trim() ||
              null
          }
        );
      showToast(
        "Aplicación creada"
      );
      setForm({
        name: "",
        sourceType: "IMAGE",
        source: "",
        branch: "",
        internalPort: "",
        memoryLimit: "",
        healthcheck: ""
      });
      await load();
      if (
        data.application
      ) {
        await choose(
          data.application
        );
      }
    } catch (failure) {
      showToast(
        failure.message ||
          "No se pudo crear la aplicación",
        "danger"
      );
    } finally {
      setWorking(false);
    }
  }

  async function deploy(application) {
    setWorking(true);
    try {
      await choose(application);
      const response =
        await deployApplication(
        adminToken,
        serverId,
        application.id
      );
      eventCursor.current = 0;
      setLogs([]);
      setActiveCommandId(
        response.commandId
      );
      setActiveCommandKind("DEPLOY");
      setActiveCommandApplicationId(null);
      showToast(
        "Despliegue en curso"
      );
      await load();
    } catch (failure) {
      showToast(
        failure.message ||
          "No se pudo desplegar",
        "danger"
      );
    } finally {
      setWorking(false);
    }
  }

  async function action(
    application,
    actionName
  ) {
    setWorking(true);
    try {
      if (
        actionName === "logs" ||
        actionName === "deploy-key"
      ) {
        await choose(application);
      }

      const response =
        await applicationAction(
        adminToken,
        serverId,
        application.id,
        actionName
      );
      if (actionName === "logs") {
        eventCursor.current = 0;
        setLogs([]);
        setActiveCommandId(
          response.commandId
        );
        setActiveCommandKind("LOGS");
        setActiveCommandApplicationId(null);
      } else if (actionName === "deploy-key") {
        eventCursor.current = 0;
        setLogs([]);
        setDeployKey(null);
        setActiveCommandApplicationId(
          application.id
        );
        setActiveCommandId(
          response.commandId
        );
        setActiveCommandKind(
          "DEPLOY_KEY"
        );
      }
      showToast(
        actionName === "remove"
          ? "Eliminación en curso"
          : "Acción enviada"
      );
      await load();
      setConfirmRemove(null);
    } catch (failure) {
      showToast(
        failure.message ||
          "No se pudo ejecutar la acción",
        "danger"
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="app-panel">
      <div className="app-panel__grid">
        <form
          className="app-create"
          onSubmit={submit}
        >
          <h3>Nueva aplicación</h3>
          <label>
            Nombre
            <input
              value={form.name}
              onChange={(event) =>
                setForm({
                  ...form,
                  name:
                    event.target.value
                })
              }
              required
              minLength={2}
              placeholder="mi-app"
            />
          </label>
          <label>
            Tipo de fuente
            <select
              value={form.sourceType}
              onChange={(event) =>
                setForm({
                  ...form,
                  sourceType:
                    event.target.value,
                  source: "",
                  branch: ""
                })
              }
            >
              <option value="IMAGE">
                Imagen Docker
              </option>
              <option value="GIT">
                Repositorio Git público
              </option>
              <option value="GIT_PRIVATE">
                Repositorio privado de GitHub
              </option>
            </select>
          </label>
          <label>
            {form.sourceType === "GIT"
              ? "URL HTTPS del repositorio"
              : form.sourceType === "GIT_PRIVATE"
                ? "URL SSH del repositorio"
              : "Imagen Docker"}
            <input
              value={form.source}
              onChange={(event) =>
                setForm({
                  ...form,
                  source:
                    event.target.value
                })
              }
              required
              placeholder={
                form.sourceType === "GIT"
                  ? "https://github.com/usuario/proyecto.git"
                  : form.sourceType === "GIT_PRIVATE"
                    ? "git@github.com:usuario/proyecto.git"
                  : "nginx:alpine"
              }
            />
          </label>
          {["GIT", "GIT_PRIVATE"].includes(
            form.sourceType
          ) && (
            <label>
              Rama (opcional)
              <input
                value={form.branch}
                onChange={(event) =>
                  setForm({
                    ...form,
                    branch:
                      event.target.value
                  })
                }
                placeholder="main"
              />
            </label>
          )}
          <label>
            Puerto interno
            <input
              type="number"
              min="1"
              max="65535"
              value={
                form.internalPort
              }
              onChange={(event) =>
                setForm({
                  ...form,
                  internalPort:
                    event.target.value
                })
              }
            />
          </label>
          <label>
            Límite RAM
            <input
              value={
                form.memoryLimit
              }
              onChange={(event) =>
                setForm({
                  ...form,
                  memoryLimit:
                    event.target.value
                })
              }
              placeholder="512m"
            />
          </label>
          <label>
            Healthcheck (opcional)
            <textarea
              value={form.healthcheck}
              onChange={(event) =>
                setForm({
                  ...form,
                  healthcheck:
                    event.target.value
                })
              }
              maxLength={500}
              rows={3}
              placeholder="curl -fsS http://localhost:3000/health"
            />
            <small>
              Un comando de una sola línea (máx. 500 caracteres),
              ejecutado dentro del contenedor. El despliegue nuevo
              sustituye al activo cuando esté saludable.
            </small>
          </label>
          <Button
            type="submit"
            disabled={working}
          >
            Crear aplicación
          </Button>
        </form>

        <div className="app-list">
          <h3>Aplicaciones</h3>
          {error && (
            <p className="app-error">
              {error}
            </p>
          )}
          {applications.length ===
            0 && (
              <p>
                No hay aplicaciones
              </p>
            )}
          {applications.map(
            (application) => (
              <article
                key={
                  application.id
                }
                className="app-card"
              >
                <button
                  type="button"
                  className="app-card__title"
                  onClick={() =>
                    choose(
                      application
                    )
                  }
                >
                  <strong>
                    {
                      application.name
                    }
                  </strong>
                  <span>
                    {
                      application.status
                    }
                  </span>
                </button>
                <code>
                  {
                    application.source
                  }
                </code>
                <div className="app-card__actions">
                  <Button
                    onClick={() =>
                      deploy(
                        application
                      )
                    }
                    disabled={
                      working
                    }
                  >
                    Desplegar
                  </Button>
                  {application.source_type ===
                    "GIT_PRIVATE" && (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          action(
                            application,
                            "deploy-key"
                          )
                        }
                        disabled={working}
                      >
                        Generar deploy key
                      </Button>
                    )}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      action(
                        application,
                        "logs"
                      )
                    }
                    disabled={working}
                  >
                    Ver logs
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      action(
                        application,
                        "restart"
                      )
                    }
                    disabled={
                      working
                    }
                  >
                    Reiniciar
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() =>
                      setConfirmRemove(
                        application
                      )
                    }
                    disabled={
                      working
                    }
                  >
                    Eliminar
                  </Button>
                </div>
              </article>
            )
          )}
        </div>
      </div>

      {selected && (
        <div className="app-history">
          <h3>
            Historial:{" "}
            {selected.name}
          </h3>
          {deployments.map(
            (deployment) => (
              <div
                key={
                  deployment.id
                }
                className="app-history__item"
              >
                <strong>
                  {
                    deployment.status
                  }
                </strong>
                <span>
                  {
                    deployment.created_at
                  }
                </span>
                {deployment.error && (
                  <p>
                    {
                      deployment.error
                    }
                  </p>
                )}

              </div>
            )
          )}
          {deployKey?.publicKey &&
            selected.id ===
              deployKey.applicationId && (
              <div className="app-deploy-key">
                <h3>Deploy key de solo lectura</h3>
                <p>
                  Añádela en GitHub: Settings → Deploy keys.
                  No habilites permiso de escritura.
                </p>
                <pre>{deployKey.publicKey}</pre>
              </div>
            )}
          {logs.length > 0 && (
            <div className="app-live-log">
              <h3>
                {activeCommandId
                  ? "Progreso en vivo"
                  : "Logs de aplicación"}
              </h3>
              <pre aria-live="polite">
                {logs.map((event) => (
                  <span
                    key={`${event.seq}-${event.created_at}`}
                    className={
                      event.stream === "stderr"
                        ? "app-live-log__stderr"
                        : ""
                    }
                  >
                    {event.message}
                    {"\n"}
                  </span>
                ))}
              </pre>
            </div>
          )}
        </div>
      )}

      {confirmRemove && (
        <ConfirmDialog
          open
          title="Eliminar aplicación"
          message={`¿Eliminar ${confirmRemove.name} y su contenedor?`}
          confirmLabel="Eliminar"
          onCancel={() =>
            setConfirmRemove(
              null
            )
          }
          onConfirm={() =>
            action(
              confirmRemove,
              "remove"
            )
          }
        />
      )}
    </section>
  );
}

export default ApplicationPanel;
