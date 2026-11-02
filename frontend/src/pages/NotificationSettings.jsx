import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppShell from "../components/layout/AppShell";
import Button from "../components/ui/Button";
import Field from "../components/ui/Field";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { useToast } from "../components/ui/toastContext";
import {
  getNotificationChannels,
  getNotificationCapabilities,
  createNotificationChannel,
  updateNotificationChannel,
  deleteNotificationChannel,
  testNotificationChannel
} from "../services/notificationService";

const TYPE_LABELS = {
  email: "Email",
  webhook: "Webhook",
  telegram: "Telegram"
};

const FORMAT_LABELS = {
  generic: "JSON genérico",
  slack: "Slack",
  discord: "Discord"
};

const EMPTY_FORM = {
  type: "webhook",
  name: "",
  enabled: true,
  address: "",
  url: "",
  format: "generic",
  secret: "",
  botToken: "",
  chatId: ""
};

function resumenCanal(channel) {
  if (channel.type === "email") {
    return channel.config?.address || "Sin dirección";
  }

  if (channel.type === "webhook") {
    return `${channel.config?.url || "Sin URL"} · ${
      FORMAT_LABELS[channel.config?.format] || channel.config?.format
    }`;
  }

  return `Chat ${channel.config?.chatId || "sin chat_id"}`;
}

function NotificationSettings() {
  const [channels, setChannels] = useState([]);
  const [capabilities, setCapabilities] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [testingId, setTestingId] = useState(null);
  const [deletingChannel, setDeletingChannel] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const showToast = useToast();

  async function cargar() {
    try {
      const [channelsDatos, capabilitiesDatos] = await Promise.all([
        getNotificationChannels(),
        getNotificationCapabilities()
      ]);

      if (channelsDatos?.success) setChannels(channelsDatos.channels || []);
      if (capabilitiesDatos?.success) {
        setCapabilities(capabilitiesDatos.capabilities);
      }
    } catch (err) {
      console.error(err);
      setError("No se pudieron cargar los canales");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelado = false;

    async function consultar() {
      try {
        const [channelsDatos, capabilitiesDatos] = await Promise.all([
          getNotificationChannels(),
          getNotificationCapabilities()
        ]);

        if (cancelado) return;

        if (channelsDatos?.success) {
          setChannels(channelsDatos.channels || []);
        }

        if (capabilitiesDatos?.success) {
          setCapabilities(capabilitiesDatos.capabilities);
        }
      } catch (err) {
        if (!cancelado) {
          console.error(err);
          setError("No se pudieron cargar los canales");
        }
      } finally {
        if (!cancelado) setLoading(false);
      }
    }

    consultar();

    return () => {
      cancelado = true;
    };
  }, []);

  function abrirCrear() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setShowForm(true);
  }

  function abrirEditar(channel) {
    setEditing(channel);
    setForm({
      type: channel.type,
      name: channel.name,
      enabled: channel.enabled,
      address: channel.config?.address || "",
      url: channel.config?.url || "",
      format: channel.config?.format || "generic",
      secret: "",
      botToken: "",
      chatId: channel.config?.chatId || ""
    });
    setFormError("");
    setShowForm(true);
  }

  function cambiarCampo(campo, valor) {
    setForm((actual) => ({ ...actual, [campo]: valor }));
  }

  function construirConfig() {
    if (form.type === "email") {
      return { address: form.address };
    }

    if (form.type === "webhook") {
      const config = { url: form.url, format: form.format };

      if (form.secret) config.secret = form.secret;

      return config;
    }

    const config = { chatId: form.chatId };

    if (form.botToken) config.botToken = form.botToken;

    return config;
  }

  async function guardar(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);

    const payload = {
      type: form.type,
      name: form.name,
      enabled: form.enabled,
      config: construirConfig()
    };

    try {
      const datos = editing
        ? await updateNotificationChannel(editing.id, payload)
        : await createNotificationChannel(payload);

      if (!datos?.success) {
        setFormError(datos?.message || "No se pudo guardar el canal");
        return;
      }

      setShowForm(false);
      showToast(editing ? "Canal actualizado" : "Canal creado");
      await cargar();
    } catch (err) {
      console.error(err);
      setFormError("No se pudo conectar con el servidor");
    } finally {
      setSaving(false);
    }
  }

  async function probar(channel) {
    setTestingId(channel.id);

    try {
      const datos = await testNotificationChannel(channel.id);

      if (datos?.success) {
        showToast(datos.message || "Notificación enviada");
      } else {
        showToast(
          datos?.message || "No se pudo enviar la notificación",
          "danger"
        );
      }
    } catch (err) {
      console.error(err);
      showToast("No se pudo conectar con el servidor", "danger");
    } finally {
      setTestingId(null);
    }
  }

  async function confirmarEliminar() {
    setDeleting(true);

    try {
      const datos = await deleteNotificationChannel(deletingChannel.id);

      if (!datos?.success) {
        showToast(datos?.message || "No se pudo eliminar", "danger");
        return;
      }

      setDeletingChannel(null);
      showToast("Canal eliminado");
      await cargar();
    } catch (err) {
      console.error(err);
      showToast("No se pudo conectar con el servidor", "danger");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AppShell>
      <Link to="/dashboard" className="back-link">
        ← Volver al dashboard
      </Link>

      <section className="section detail-head">
        <div>
          <p className="section__eyebrow">Ajustes</p>
          <h2 className="detail-head__name">Notificaciones</h2>
          <p className="detail-head__desc">
            Canales que reciben un aviso cuando se crea o resuelve una alerta.
          </p>
        </div>

        <div className="detail-head__actions">
          <Button variant="primary" onClick={abrirCrear}>
            Nuevo canal
          </Button>
        </div>
      </section>

      {capabilities && !capabilities.email && (
        <div className="sh-alert" role="status">
          El canal de email no está disponible: define SMTP_HOST en el
          backend para habilitarlo.
        </div>
      )}

      {error && (
        <div className="sh-alert" role="alert">
          {error}
        </div>
      )}

      <section className="section">
        {loading && <p className="modal__sub">Cargando canales...</p>}

        {!loading && channels.length === 0 && (
          <div className="empty-state">
            <strong>Sin canales</strong>
            Crea un canal para recibir las alertas fuera del dashboard.
          </div>
        )}

        {!loading && channels.length > 0 && (
          <div className="file-list">
            {channels.map((channel) => (
              <div className="file-row" key={channel.id}>
                <div className="file-row__info">
                  <span
                    className={`status-pill ${
                      channel.enabled
                        ? "status-pill--active"
                        : "status-pill--inactive"
                    }`}
                  >
                    {channel.enabled ? "Activo" : "Desactivado"}
                  </span>

                  <div className="settings-channel">
                    <span className="file-row__name">{channel.name}</span>
                    <span className="settings-channel__meta">
                      {TYPE_LABELS[channel.type]} · {resumenCanal(channel)}
                    </span>
                  </div>
                </div>

                <div className="file-row__actions">
                  <Button
                    variant="ghost"
                    className="sh-btn--sm"
                    onClick={() => probar(channel)}
                    disabled={testingId === channel.id}
                  >
                    {testingId === channel.id ? "Enviando..." : "Probar"}
                  </Button>

                  <Button
                    variant="ghost"
                    className="sh-btn--sm"
                    onClick={() => abrirEditar(channel)}
                  >
                    Editar
                  </Button>

                  <Button
                    variant="ghost"
                    className="sh-btn--sm"
                    onClick={() => setDeletingChannel(channel)}
                  >
                    Eliminar
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {showForm && (
        <div className="modal-backdrop" onClick={() => setShowForm(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal__title">
              {editing ? "Editar canal" : "Nuevo canal"}
            </h3>
            <p className="modal__sub">
              {form.type === "email"
                ? "Recibe un correo por cada alerta."
                : form.type === "webhook"
                ? "El backend hará un POST a la URL indicada."
                : "El backend enviará un mensaje con el bot indicado."}
            </p>

            <form onSubmit={guardar} noValidate>
              {formError && (
                <div className="sh-alert" role="alert">
                  {formError}
                </div>
              )}

              <label className="sh-field">
                <span className="sh-field__label">Tipo</span>
                <select
                  className="sh-field__input"
                  value={form.type}
                  disabled={Boolean(editing)}
                  onChange={(e) => cambiarCampo("type", e.target.value)}
                >
                  <option value="webhook">Webhook</option>
                  <option value="email" disabled={capabilities && !capabilities.email}>
                    Email
                  </option>
                  <option value="telegram">Telegram</option>
                </select>
              </label>

              <Field
                label="Nombre"
                type="text"
                required
                value={form.name}
                onChange={(e) => cambiarCampo("name", e.target.value)}
                placeholder="Equipo de guardia"
              />

              {form.type === "email" && (
                <Field
                  label="Dirección de correo"
                  type="email"
                  required
                  value={form.address}
                  onChange={(e) => cambiarCampo("address", e.target.value)}
                  placeholder="ops@empresa.com"
                />
              )}

              {form.type === "webhook" && (
                <>
                  <Field
                    label="URL"
                    type="url"
                    required
                    value={form.url}
                    onChange={(e) => cambiarCampo("url", e.target.value)}
                    placeholder="https://hooks.slack.com/services/..."
                  />

                  <label className="sh-field">
                    <span className="sh-field__label">Formato</span>
                    <select
                      className="sh-field__input"
                      value={form.format}
                      onChange={(e) => cambiarCampo("format", e.target.value)}
                    >
                      <option value="generic">JSON genérico</option>
                      <option value="slack">Slack</option>
                      <option value="discord">Discord</option>
                    </select>
                  </label>

                  <Field
                    label="Secreto de firma (opcional)"
                    type="password"
                    value={form.secret}
                    onChange={(e) => cambiarCampo("secret", e.target.value)}
                    placeholder={
                      editing ? "Dejar vacío para conservar" : "Opcional"
                    }
                  />
                </>
              )}

              {form.type === "telegram" && (
                <>
                  <Field
                    label="Bot token"
                    type="password"
                    required={!editing}
                    value={form.botToken}
                    onChange={(e) => cambiarCampo("botToken", e.target.value)}
                    placeholder={
                      editing ? "Dejar vacío para conservar" : "123456:ABC..."
                    }
                  />

                  <Field
                    label="Chat ID"
                    type="text"
                    required
                    value={form.chatId}
                    onChange={(e) => cambiarCampo("chatId", e.target.value)}
                    placeholder="-1001234567890"
                  />
                </>
              )}

              {editing && (
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) =>
                      cambiarCampo("enabled", e.target.checked)
                    }
                  />
                  Canal activo
                </label>
              )}

              <div className="modal__actions">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowForm(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? "Guardando..." : "Guardar canal"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingChannel && (
        <ConfirmDialog
          title="Eliminar canal"
          message={`¿Seguro que quieres eliminar "${deletingChannel.name}"? Dejará de recibir alertas.`}
          confirmLabel="Eliminar"
          loading={deleting}
          onCancel={() => setDeletingChannel(null)}
          onConfirm={confirmarEliminar}
        />
      )}
    </AppShell>
  );
}

export default NotificationSettings;
