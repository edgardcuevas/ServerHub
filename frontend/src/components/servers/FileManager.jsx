import { useCallback, useEffect, useRef, useState } from "react";
import {
  browseFiles,
  clearStoredPath,
  createFolder,
  deleteFile,
  downloadStream,
  getStoredPath,
  moveFile,
  renameFile,
  downloadCommandResult,
  requestDownload,
  requestStreamDownload,
  requestStreamUpload,
  searchFiles,
  setStoredPath,
  uploadFile,
  uploadStream,
  waitForCommand
} from "../../services/fileService";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import PromptDialog from "../ui/PromptDialog";
import NewFileDialog from "../ui/NewFileDialog";
import EditFileDialog from "../ui/EditFileDialog";
import { useToast } from "../ui/toastContext";

const LIMITE_EDICION_BYTES = 2 * 1024 * 1024;

async function listarCarpeta(adminToken, serverId, path) {
  const datos = await browseFiles(adminToken, serverId, path);

  if (!datos.success) {
    throw new Error(datos.message || "No se pudo listar la carpeta");
  }

  return waitForCommand(adminToken, serverId, datos.command.id);
}

function separadorDe(ruta) {
  return ruta && ruta.includes("\\") ? "\\" : "/";
}

function unirRuta(base, nombre) {
  if (!base) return nombre;

  const separador = separadorDe(base);

  return base.endsWith(separador)
    ? `${base}${nombre}`
    : `${base}${separador}${nombre}`;
}

function carpetaPadre(rutaCompleta) {
  const separador = separadorDe(rutaCompleta);
  const partes = rutaCompleta.split(separador).filter(Boolean);

  partes.pop();

  return separador === "\\"
    ? `${partes.join(separador)}\\`
    : `/${partes.join(separador)}`;
}

function formatearTamaño(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function textoABase64(texto) {
  const bytes = new TextEncoder().encode(texto);
  let binario = "";
  bytes.forEach((b) => { binario += String.fromCharCode(b); });
  return btoa(binario);
}

function base64ATexto(base64) {
  const binario = atob(base64);
  const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function FileManager({ serverId, adminToken }) {

  const [pathStack, setPathStack] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [busquedaServidor, setBusquedaServidor] = useState(null);
  const [buscando, setBuscando] = useState(false);

  const [showNewFolder, setShowNewFolder] = useState(false);
  const [showNewFile, setShowNewFile] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [moving, setMoving] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [editingFile, setEditingFile] = useState(null);

  const showToast = useToast();
  const currentPath = pathStack[pathStack.length - 1];
  const requestIdRef = useRef(0);

  const cargar = useCallback(async (path) => {

  const idPeticion = ++requestIdRef.current;

  setLoading(true);
  setError("");

  try {

    const resultado = await listarCarpeta(adminToken, serverId, path);

    if (idPeticion !== requestIdRef.current) return;

    setItems(resultado.items || []);

    if (!path) {
      setPathStack([resultado.path]);
    }

  } catch (err) {

    if (idPeticion !== requestIdRef.current) return;

    console.error(err);

    setError(err.message || "No se pudo listar la carpeta");

  } finally {

    if (idPeticion === requestIdRef.current) {
      setLoading(false);
    }

  }

}, [adminToken, serverId]);

  // La restauración de la carpeta vive dentro del efecto para no encadenar
  // renders al montar el componente.
  useEffect(() => {
    let cancelado = false;

    async function cargarInicial() {
      const guardada = getStoredPath(serverId);
      const ruta = guardada && guardada.length > 0 ? guardada[guardada.length - 1] : undefined;
      const idPeticion = ++requestIdRef.current;
      let fallo = null;

      try {

        const resultado = await listarCarpeta(adminToken, serverId, ruta);

        if (cancelado || idPeticion !== requestIdRef.current) return;

        setItems(resultado.items || []);
        setPathStack(ruta ? guardada : [resultado.path]);

      } catch (err) {

        fallo = err;

      } finally {

        if (!cancelado && idPeticion === requestIdRef.current) setLoading(false);

      }

      if (!fallo || cancelado) return;

      console.error(fallo);

      if (ruta) {
        clearStoredPath(serverId);
        setPathStack([]);
        cargar(undefined);
        return;
      }

      setError(fallo.message || "No se pudo listar la carpeta");
    }

    cargarInicial();

    return () => {
      cancelado = true;
    };
  }, [adminToken, serverId, cargar]);

  useEffect(() => {

    if (pathStack.length > 0) {
      setStoredPath(serverId, pathStack);
    }

  }, [pathStack, serverId]);

    function entrarACarpeta(item) {
    setSearchTerm("");
    setBusquedaServidor(null);
    setPathStack((pila) => [...pila, item.path]);
    cargar(item.path);
  }

  function subirNivel() {
    if (pathStack.length <= 1) return;

    setSearchTerm("");
    const nuevaPila = pathStack.slice(0, -1);
    setPathStack(nuevaPila);
    cargar(nuevaPila[nuevaPila.length - 1]);
  }

  async function crearCarpeta(nombre) {

    if (!nombre.trim()) return;

    setWorking(true);

    try {

      const nuevaRuta = unirRuta(currentPath, nombre.trim());
      const datos = await createFolder(adminToken, serverId, nuevaRuta);

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast("Carpeta creada");
      setShowNewFolder(false);
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo crear la carpeta", "danger");

    } finally {

      setWorking(false);

    }

  }

  async function crearArchivo(nombre, contenido) {

    if (!nombre.trim()) return;

    setWorking(true);

    try {

      const nuevaRuta = unirRuta(currentPath, nombre.trim());
      const contenidoBase64 = textoABase64(contenido || "");
      const datos = await uploadFile(adminToken, serverId, nuevaRuta, contenidoBase64);

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast("Archivo creado");
      setShowNewFile(false);
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo crear el archivo", "danger");

    } finally {

      setWorking(false);

    }

  }

  async function confirmarRenombrar(nuevoNombre) {

    if (!nuevoNombre.trim() || !renaming) return;

    setWorking(true);

    try {

      const nuevaRuta = unirRuta(carpetaPadre(renaming.path), nuevoNombre.trim());
      const datos = await renameFile(adminToken, serverId, renaming.path, nuevaRuta);

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast("Renombrado correctamente");
      setRenaming(null);
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo renombrar", "danger");

    } finally {

      setWorking(false);

    }

  }

  async function confirmarMover(destino) {

    if (!destino.trim() || !moving) return;

    setWorking(true);

    try {

      const datos = await moveFile(adminToken, serverId, moving.path, destino.trim());

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast("Movido correctamente");
      setMoving(null);
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo mover", "danger");

    } finally {

      setWorking(false);

    }

  }

  async function confirmarEliminar() {

    if (!deleting) return;

    setWorking(true);

    try {

      const datos = await deleteFile(adminToken, serverId, deleting.path);

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast("Eliminado correctamente");
      setDeleting(null);
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo eliminar", "danger");

    } finally {

      setWorking(false);

    }

  }

    async function descargar(item) {

    setWorking(true);

    try {

      const datos = await requestStreamDownload(adminToken, serverId, item.path);

      if (!datos.success) throw new Error(datos.message);

            const { blob } = await downloadStream(adminToken, datos.transferId);

      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = item.name;
      enlace.click();
      URL.revokeObjectURL(url);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo descargar el archivo", "danger");

    } finally {

      setWorking(false);

    }

  }

    async function descargarCopiaEdicion() {

    if (!editingFile) return;

    try {

      const { blob, fileName } = await downloadCommandResult(editingFile.commandId);

      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = fileName || editingFile.name;
      enlace.click();
      URL.revokeObjectURL(url);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo descargar el archivo", "danger");

    }

  }

  async function abrirEditor(item) {

    if (item.size > LIMITE_EDICION_BYTES) {
      showToast("El archivo es muy grande para editar acá, descargalo en su lugar", "danger");
      return;
    }

    setWorking(true);

    try {

      const datos = await requestDownload(adminToken, serverId, item.path);

      if (!datos.success) throw new Error(datos.message);

      const resultado = await waitForCommand(adminToken, serverId, datos.command.id);

        setEditingFile({
        path: item.path,
        name: item.name,
        content: base64ATexto(resultado.content),
        commandId: datos.command.id
      });

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo abrir el archivo", "danger");

    } finally {

      setWorking(false);

    }

  }

  async function guardarEdicion(nuevoContenido) {

    if (!editingFile) return;

    setWorking(true);

    try {

      const contenidoBase64 = textoABase64(nuevoContenido);
      const datos = await uploadFile(adminToken, serverId, editingFile.path, contenidoBase64);

      if (!datos.success) throw new Error(datos.message);

      await waitForCommand(adminToken, serverId, datos.command.id);

      showToast("Archivo guardado");
      setEditingFile(null);
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo guardar el archivo", "danger");

    } finally {

      setWorking(false);

    }

  }

    async function subirArchivo(evento) {

    const archivo = evento.target.files?.[0];
    if (!archivo) return;

    setWorking(true);

    try {

      const rutaDestino = unirRuta(currentPath, archivo.name);
      const datos = await requestStreamUpload(adminToken, serverId, rutaDestino);

      if (!datos.success) throw new Error(datos.message);

      await uploadStream(adminToken, datos.transferId, archivo);

      showToast("Archivo subido");
      cargar(currentPath);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo subir el archivo", "danger");

    } finally {

      setWorking(false);

    }

  }

  async function buscarEnServidor() {

    if (!searchTerm.trim()) return;

    setBuscando(true);
    setError("");

    try {

      const datos = await searchFiles(adminToken, serverId, currentPath, searchTerm.trim(), 100);

      if (!datos.success) throw new Error(datos.message || "No se pudo buscar en el servidor");

      const resultado = await waitForCommand(adminToken, serverId, datos.command.id);

      setBusquedaServidor(resultado);

    } catch (err) {

      console.error(err);
      showToast(err.message || "No se pudo buscar en el servidor", "danger");

    } finally {

      setBuscando(false);

    }

  }

  function salirDeBusqueda() {
    setBusquedaServidor(null);
    setSearchTerm("");
  }

  const enBusqueda = !!busquedaServidor;

  const itemsFiltrados = enBusqueda
    ? busquedaServidor.items
    : items.filter((item) => item.name.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
        <section className="section">
      <div className="section__head">
        <h2 className="section__title">Archivos</h2>
      </div>

      <div className="file-manager__toolbar">
        <span className="file-manager__path">{currentPath || "/"}</span>

        <div className="file-manager__actions">
          <Button variant="ghost" className="sh-btn--sm" onClick={subirNivel} disabled={pathStack.length <= 1}>
            Subir nivel
          </Button>
          <Button variant="ghost" className="sh-btn--sm" onClick={() => setShowNewFolder(true)} disabled={working}>
            Nueva carpeta
          </Button>
          <Button variant="ghost" className="sh-btn--sm" onClick={() => setShowNewFile(true)} disabled={working}>
            Nuevo archivo
          </Button>
          <label className={`sh-btn sh-btn--ghost sh-btn--sm${working ? " sh-btn--disabled" : ""}`}>
            Subir archivo
            <input type="file" hidden onChange={subirArchivo} disabled={working} />
          </label>
        </div>
      </div>

            <div className="file-manager__search">
        <input
          type="text"
          className="sh-field__input"
          placeholder="Buscar en esta carpeta..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        <Button
          variant="ghost"
          className="sh-btn--sm"
          onClick={buscarEnServidor}
          disabled={!searchTerm.trim() || buscando}
        >
          {buscando ? "Buscando..." : "Buscar en todo el servidor"}
        </Button>
        {enBusqueda && (
          <Button variant="ghost" className="sh-btn--sm" onClick={salirDeBusqueda}>
            Volver a la carpeta
          </Button>
        )}
      </div>

            {error && <div className="sh-alert" role="alert">{error}</div>}

      {enBusqueda && !buscando && (
        <p className="modal__sub">
          {busquedaServidor.items.length} resultado{busquedaServidor.items.length === 1 ? "" : "s"} para "{busquedaServidor.query}" en {busquedaServidor.rootPath}
          {busquedaServidor.truncated ? " — hay más resultados, afiná la búsqueda" : ""}
        </p>
      )}

      {loading || buscando ? (
        <p className="modal__sub" style={{ marginBottom: 0 }}>{buscando ? "Buscando en el servidor..." : "Cargando..."}</p>
      ) : itemsFiltrados.length === 0 ? (
        <div className="empty-state">
          <strong>{enBusqueda || searchTerm ? "Sin resultados" : "Carpeta vacía"}</strong>
          {enBusqueda
            ? "No encontramos archivos ni carpetas que coincidan en el servidor."
            : searchTerm
            ? "No encontramos archivos que coincidan con la búsqueda."
            : "No hay archivos ni carpetas acá."}
        </div>
      ) : (
        <div className="file-list file-list--scroll">
          {itemsFiltrados.map((item) => (
            <div className="file-row" key={item.path}>
              <div
                className={`file-row__info${item.type === "directory" ? " file-row__info--dir" : ""}`}
                onClick={() => item.type === "directory" && entrarACarpeta(item)}
              >
                <span className="file-row__name">
                  {item.type === "directory" ? "📁" : "📄"} {enBusqueda ? item.path : item.name}
                </span>
                {item.type === "file" && (
                  <span className="file-row__meta">{formatearTamaño(item.size)}</span>
                )}
              </div>

              <div className="file-row__actions">
                {item.type === "file" && (
                  <>
                    <Button variant="ghost" className="sh-btn--sm" onClick={() => descargar(item)} disabled={working}>
                      Descargar
                    </Button>
                    <Button variant="ghost" className="sh-btn--sm" onClick={() => abrirEditor(item)} disabled={working}>
                      Editar
                    </Button>
                  </>
                )}
                <Button variant="ghost" className="sh-btn--sm" onClick={() => setRenaming(item)} disabled={working}>
                  Renombrar
                </Button>
                <Button variant="ghost" className="sh-btn--sm" onClick={() => setMoving(item)} disabled={working}>
                  Mover
                </Button>
                <Button variant="ghost" className="sh-btn--sm" onClick={() => setDeleting(item)} disabled={working}>
                  Eliminar
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showNewFolder && (
        <PromptDialog
          title="Nueva carpeta"
          label="Nombre de la carpeta"
          confirmLabel="Crear"
          loadingLabel="Creando..."
          loading={working}
          onCancel={() => setShowNewFolder(false)}
          onConfirm={crearCarpeta}
        />
      )}

      {showNewFile && (
        <NewFileDialog
          loading={working}
          onCancel={() => setShowNewFile(false)}
          onConfirm={crearArchivo}
        />
      )}

            {editingFile && (
        <EditFileDialog
          fileName={editingFile.name}
          initialContent={editingFile.content}
          loading={working}
          onCancel={() => setEditingFile(null)}
          onConfirm={guardarEdicion}
          onDownload={descargarCopiaEdicion}
        />
      )}

      {renaming && (
        <PromptDialog
          title="Renombrar"
          label="Nuevo nombre"
          initialValue={renaming.name}
          confirmLabel="Renombrar"
          loadingLabel="Renombrando..."
          loading={working}
          onCancel={() => setRenaming(null)}
          onConfirm={confirmarRenombrar}
        />
      )}

      {moving && (
        <PromptDialog
          title="Mover"
          message={`Ingresá la ruta de destino completa para "${moving.name}".`}
          label="Ruta de destino"
          confirmLabel="Mover"
          loadingLabel="Moviendo..."
          loading={working}
          onCancel={() => setMoving(null)}
          onConfirm={confirmarMover}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Eliminar"
          message={`¿Seguro que querés eliminar "${deleting.name}"? Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          loading={working}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmarEliminar}
        />
      )}
    </section>
  );
}

export default FileManager;