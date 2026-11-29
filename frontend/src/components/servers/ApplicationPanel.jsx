import {
  useEffect,
  useState
} from "react";
import {
  applicationAction,
  createApplication,
  deployApplication,
  getApplications,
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
  const [form, setForm] =
    useState({
      name: "",
      source: "",
      internalPort: "",
      memoryLimit: ""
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
            sourceType:
              "IMAGE",
            source:
              form.source,
            internalPort:
              form.internalPort
                ? Number(
                    form.internalPort
                  )
                : null,
            memoryLimit:
              form.memoryLimit ||
              null
          }
        );
      showToast(
        "Aplicación creada"
      );
      setForm({
        name: "",
        source: "",
        internalPort: "",
        memoryLimit: ""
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
      await deployApplication(
        adminToken,
        serverId,
        application.id
      );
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
      await applicationAction(
        adminToken,
        serverId,
        application.id,
        actionName
      );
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
            Imagen Docker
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
              placeholder="nginx:alpine"
            />
          </label>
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
