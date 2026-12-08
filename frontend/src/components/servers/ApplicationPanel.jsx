import {
  useEffect,
  useRef,
  useState
} from "react";
import {
  applicationAction,
  createApplication,
  createApplicationZipUpload,
  setApplicationDomain,
  deployApplication,
  replaceApplicationEnv,
  replaceApplicationVolumes,
  getApplicationCommandState,
  getApplications,
  getApplicationEvents,
  getApplicationDeployments
} from "../../services/applicationService";
import {
  uploadStream,
  waitForCommand
} from "../../services/fileService";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useToast } from "../ui/toastContext";

const MAX_ZIP_FILE_BYTES =
  100 * 1024 * 1024;

async function validateZipFile(file) {
  if (
    !file ||
    !/\.zip$/i.test(file.name) ||
    file.size < 4 ||
    file.size > MAX_ZIP_FILE_BYTES
  ) {
    throw new Error(
      "Selecciona un archivo .zip de hasta 100 MiB"
    );
  }

  const signature =
    new Uint8Array(
      await file.slice(0, 4).arrayBuffer()
    );

  if (
    signature[0] !== 0x50 ||
    signature[1] !== 0x4b ||
    signature[2] !== 0x03 ||
    signature[3] !== 0x04
  ) {
    throw new Error(
      "El archivo seleccionado no parece ser un ZIP válido"
    );
  }
}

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
  const [zipFile, setZipFile] =
    useState(null);
  const [zipUploadApplication, setZipUploadApplication] =
    useState(null);
  const [zipUploadMessage, setZipUploadMessage] =
    useState("");
  const [domainEditor, setDomainEditor] =
    useState(null);
  const [envEditor, setEnvEditor] =
    useState(null);
  const [volumeEditor, setVolumeEditor] =
    useState(null);
  const [logs, setLogs] =
    useState([]);
  const zipUploadInput =
    useRef(null);
  const eventCursor =
    useRef(0);
  const [form, setForm] =
    useState({
      name: "",
      sourceType: "IMAGE",
      source: "",
      branch: "",
      internalPort: "",
      domain: "",
      memoryLimit: "",
      healthcheck: "",
      compose: ""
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
      return response.applications || [];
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

  async function uploadZipForApplication(
    application,
    file
  ) {
    await validateZipFile(file);
    setZipUploadMessage(
      `Preparando la subida de ${application.name}...`
    );

    const prepareResponse =
      await applicationAction(
        adminToken,
        serverId,
        application.id,
        "prepare-zip"
      );
    await waitForCommand(
      adminToken,
      serverId,
      prepareResponse.commandId,
      {
        timeoutMs: 60000
      }
    );

    setZipUploadMessage(
      `Subiendo ${file.name}...`
    );
    const transfer =
      await createApplicationZipUpload(
        adminToken,
        serverId,
        application.id,
        prepareResponse.commandId
      );
    await uploadStream(
      adminToken,
      transfer.transferId,
      file
    );

    setZipUploadMessage("");
    const refreshed =
      await load();
    const updatedApplication =
      refreshed?.find(
        (item) =>
          item.id === application.id
      );
    if (updatedApplication) {
      await choose(updatedApplication);
    }
  }

  async function handleZipFileChange(event) {
    const file =
      event.target.files?.[0];
    const application =
      zipUploadApplication;
    event.target.value = "";
    setZipUploadApplication(null);

    if (!file || !application) {
      return;
    }

    setWorking(true);
    try {
      await uploadZipForApplication(
        application,
        file
      );
      showToast(
        "ZIP subido correctamente"
      );
    } catch (failure) {
      setZipUploadMessage("");
      showToast(
        failure.message ||
          "No se pudo subir el ZIP",
        "danger"
      );
      await load();
    } finally {
      setWorking(false);
    }
  }

  function chooseZipFile(application) {
    setZipUploadApplication(
      application
    );
    zipUploadInput.current?.click();
  }

  async function submit(event) {
    event.preventDefault();
    setWorking(true);

    try {
      const sourceType =
        form.sourceType;
      const selectedZipFile =
        zipFile;

      if (sourceType === "ZIP") {
        await validateZipFile(
          selectedZipFile
        );
      }

      const data =
        await createApplication(
          adminToken,
          serverId,
          {
            name:
              form.name,
            sourceType,
            source:
              sourceType === "ZIP"
                ? null
                : sourceType === "COMPOSE"
                  ? form.compose
                  : form.source,
            branch:
              form.branch || null,
            internalPort:
              form.internalPort
                ? Number(
                    form.internalPort
                  )
                : null,
            domain:
              form.domain?.trim() ||
                null,
            memoryLimit:
              form.memoryLimit ||
              null,
            healthcheck:
              form.healthcheck.trim() ||
              null
          }
        );
      showToast(
        sourceType === "ZIP"
          ? "Aplicación creada; iniciando subida"
          : "Aplicación creada"
      );
      setForm({
        name: "",
        sourceType: "IMAGE",
        source: "",
        branch: "",
        internalPort: "",
        domain: "",
        memoryLimit: "",
        healthcheck: "",
        compose: ""
      });
      setZipFile(null);
      await load();
      if (
        data.application
      ) {
        await choose(
          data.application
        );
        if (sourceType === "ZIP") {
          try {
            await uploadZipForApplication(
              data.application,
              selectedZipFile
            );
            showToast(
              "ZIP subido correctamente"
            );
          } catch (failure) {
            setZipUploadMessage("");
            showToast(
              `Aplicación creada, pero no se pudo subir el ZIP: ${failure.message}`,
              "danger"
            );
          }
        }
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
                {
                  setForm({
                    ...form,
                    sourceType:
                      event.target.value,
                    source: "",
                    branch: "",
                    compose: ""
                  });
                  setZipFile(null);
                }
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
              <option value="ZIP">
                Archivo ZIP local
              </option>
              <option value="COMPOSE">
                Docker Compose
              </option>
            </select>
          </label>
          {form.sourceType === "COMPOSE" ? (
            <label>
              docker-compose.yml
              <textarea
                value={form.compose}
                onChange={(event) =>
                  setForm({
                    ...form,
                    compose:
                      event.target.value
                  })
                }
                required
                maxLength={65536}
                rows={12}
                placeholder={"services:\n  web:\n    image: nginx:alpine\n    expose:\n      - \"80\""}
              />
              <small>
                Se usa el primer servicio declarado para el dominio.
              </small>
            </label>
          ) : form.sourceType === "ZIP" ? (
            <label>
              Archivo ZIP (máx. 100 MiB)
              <input
                type="file"
                accept=".zip,application/zip"
                onChange={(event) =>
                  setZipFile(
                    event.target.files?.[0] ||
                      null
                  )
                }
                required
              />
              <small>
                Debe incluir un Dockerfile en la raíz.
              </small>
            </label>
          ) : (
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
          )}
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
            Dominio (opcional)
            <input
              type="text"
              value={form.domain}
              onChange={(event) =>
                setForm({
                  ...form,
                  domain:
                    event.target.value
                })
              }
              placeholder="app.ejemplo.com"
            />
            <small>
              Debe apuntar a la IP del servidor antes de desplegar.
            </small>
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
          {zipUploadMessage && (
            <p role="status">
              {zipUploadMessage}
            </p>
          )}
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
                  {application.source_type === "ZIP"
                    ? application.source ===
                      "ZIP_UPLOAD_PENDING"
                      ? "ZIP pendiente de subir"
                      : "ZIP cargado"
                    : application.source_type === "COMPOSE"
                      ? "Docker Compose"
                    : application.source}
                </code>
                {application.domain && (
                  <div className="app-card__domain">
                    <a href={"https://" + application.domain} target="_blank" rel="noreferrer">{application.domain}</a>
                    <span>{application.tls_status || "PENDING"}</span>
                  </div>
                )}
                <div className="app-card__actions">
                  <Button
                    variant="ghost"
                    onClick={() =>
                      setDomainEditor({
                        application,
                        value:
                          application.domain || ""
                      })
                    }
                    disabled={working}
                  >
                    Dominio
                  </Button>
                  <Button
                    onClick={() =>
                      deploy(
                        application
                      )
                    }
                    disabled={
                      working ||
                      (application.source_type === "ZIP" &&
                        application.source ===
                          "ZIP_UPLOAD_PENDING")
                    }
                  >
                    Desplegar
                  </Button>
                  {application.source_type === "ZIP" && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        chooseZipFile(
                          application
                        )
                      }
                      disabled={working}
                    >
                      {application.source ===
                      "ZIP_UPLOAD_PENDING"
                        ? "Subir ZIP"
                        : "Cambiar ZIP"}
                    </Button>
                  )}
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
                  {application.status === "STOPPED" && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        action(
                          application,
                          "start"
                        )
                      }
                      disabled={working}
                    >
                      Iniciar
                    </Button>
                  )}
                  {application.status === "RUNNING" && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        action(
                          application,
                          "stop"
                        )
                      }
                      disabled={working}
                    >
                      Parar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      action(
                        application,
                        "rollback"
                      )
                    }
                    disabled={
                      working ||
                      application.status === "CREATED"
                    }
                  >
                    Rollback
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      setEnvEditor({
                        application,
                        value:
                          JSON.stringify(
                            application.env || {},
                            null,
                            2
                          )
                      })
                    }
                    disabled={working}
                  >
                    Variables
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      setVolumeEditor({
                        application,
                        value:
                          JSON.stringify(
                            application.volumes || [],
                            null,
                            2
                          )
                      })
                    }
                    disabled={working}
                  >
                    Volúmenes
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
      {domainEditor && (
        <div className="app-domain-editor">
          <h4>Dominio de {domainEditor.application.name}</h4>
          <input
            type="text"
            value={domainEditor.value}
            onChange={(event) =>
              setDomainEditor({
                ...domainEditor,
                value: event.target.value
              })
            }
            placeholder="app.ejemplo.com"
          />
          <div className="app-domain-editor__actions">
            <Button
              onClick={async () => {
                setWorking(true);
                try {
                  await setApplicationDomain(
                    adminToken,
                    serverId,
                    domainEditor.application.id,
                    domainEditor.value.trim() ||
                      null
                  );
                  setDomainEditor(null);
                  await load();
                  showToast("Dominio actualizado");
                } catch (failure) {
                  showToast(
                    failure.message ||
                      "No se pudo actualizar el dominio",
                    "danger"
                  );
                } finally {
                  setWorking(false);
                }
              }}
              disabled={working}
            >
              Guardar
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                setDomainEditor(null)
              }
              disabled={working}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {envEditor && (
        <div className="app-domain-editor">
          <h4>Variables de entorno de {envEditor.application.name}</h4>
          <textarea
            value={envEditor.value}
            onChange={(event) =>
              setEnvEditor({
                ...envEditor,
                value: event.target.value
              })
            }
            rows={10}
            placeholder={'{"PORT":"3000"}'}
          />
          <small>
            Objeto JSON. Cada clave debe empezar por una letra o guion bajo.
          </small>
          <div className="app-domain-editor__actions">
            <Button
              onClick={async () => {
                setWorking(true);
                try {
                  const env =
                    JSON.parse(
                      envEditor.value ||
                        "{}"
                    );
                  await replaceApplicationEnv(
                    adminToken,
                    serverId,
                    envEditor.application.id,
                    env
                  );
                  setEnvEditor(null);
                  await load();
                  showToast(
                    "Variables actualizadas"
                  );
                } catch (failure) {
                  showToast(
                    failure.message ||
                      "JSON o variables no válidas",
                    "danger"
                  );
                } finally {
                  setWorking(false);
                }
              }}
              disabled={working}
            >
              Guardar
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                setEnvEditor(null)
              }
              disabled={working}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {volumeEditor && (
        <div className="app-domain-editor">
          <h4>Volúmenes de {volumeEditor.application.name}</h4>
          <textarea
            value={volumeEditor.value}
            onChange={(event) =>
              setVolumeEditor({
                ...volumeEditor,
                value: event.target.value
              })
            }
            rows={10}
            placeholder={'[{"volumeName":"app-data","containerPath":"/data","readOnly":false}]'}
          />
          <small>
            Lista JSON. Usa hostPath o volumeName y containerPath.
          </small>
          <div className="app-domain-editor__actions">
            <Button
              onClick={async () => {
                setWorking(true);
                try {
                  const volumes =
                    JSON.parse(
                      volumeEditor.value ||
                        "[]"
                    );
                  await replaceApplicationVolumes(
                    adminToken,
                    serverId,
                    volumeEditor.application.id,
                    volumes
                  );
                  setVolumeEditor(null);
                  await load();
                  showToast(
                    "Volúmenes actualizados"
                  );
                } catch (failure) {
                  showToast(
                    failure.message ||
                      "JSON o volúmenes no válidos",
                    "danger"
                  );
                } finally {
                  setWorking(false);
                }
              }}
              disabled={working}
            >
              Guardar
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                setVolumeEditor(null)
              }
              disabled={working}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <input
        ref={zipUploadInput}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={handleZipFileChange}
      />
    </section>
  );
}

export default ApplicationPanel;
