import { apiFetch, apiRequest, adminHeaders } from "./apiClient";

const PATH_STORAGE_PREFIX = "sh_file_path_";

function llamarFiles(adminToken, serverId, accion, body) {
  return apiFetch(`/api/server/${serverId}/files/${accion}`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify(body)
  });
}

export function browseFiles(adminToken, serverId, path) {
  return llamarFiles(adminToken, serverId, "browse", { path });
}

export function requestDownload(adminToken, serverId, path) {
  return llamarFiles(adminToken, serverId, "download", { path });
}

export function uploadFile(adminToken, serverId, path, content) {
  return llamarFiles(adminToken, serverId, "upload", { path, content });
}

export function createFolder(adminToken, serverId, path) {
  return llamarFiles(adminToken, serverId, "create-folder", { path });
}

export function renameFile(adminToken, serverId, oldPath, newPath) {
  return llamarFiles(adminToken, serverId, "rename", { oldPath, newPath });
}

export function deleteFile(adminToken, serverId, path) {
  return llamarFiles(adminToken, serverId, "delete", { path });
}

export function moveFile(adminToken, serverId, sourcePath, destinationPath) {
  return llamarFiles(adminToken, serverId, "move", { sourcePath, destinationPath });
}

export function searchFiles(
  adminToken,
  serverId,
  rootPath,
  query,
  limit = 100
) {
  return llamarFiles(adminToken, serverId, "search", { rootPath, query, limit });
}

export function requestStreamDownload(adminToken, serverId, path) {
  return apiFetch(`/api/transfers/${serverId}/download`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ filePath: path })
  });
}

export async function downloadStream(adminToken, transferId) {

  const respuesta = await apiRequest(
    `/api/transfers/download/${transferId}`,
    { headers: adminHeaders(adminToken) }
  );

  if (!respuesta.ok) {
    throw new Error(await mensajeDeError(
      respuesta,
      "No se pudo descargar el archivo"
    ));
  }

  return await leerBlob(respuesta);

}

export function getCommandStatus(adminToken, serverId, commandId) {
  return apiFetch(`/api/server/${serverId}/commands/${commandId}`, {
    headers: adminHeaders(adminToken)
  });
}

export async function waitForCommand(
  adminToken,
  serverId,
  commandId,
  { intervalMs = 1500, timeoutMs = 30000 } = {}
) {

  const inicio = Date.now();

  while (Date.now() - inicio < timeoutMs) {

    const datos = await getCommandStatus(adminToken, serverId, commandId);

    if (!datos.success) {
      throw new Error(datos.message || "No se pudo consultar el comando");
    }

    if (datos.command.status === "COMPLETED") {
      return datos.command.result;
    }

    if (datos.command.status === "FAILED") {
      throw new Error(datos.command.result?.error || "El comando falló en el agente");
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error("Tiempo de espera agotado");
}

export async function downloadCommandResult(commandId) {

  const respuesta = await apiRequest(
    `/api/agent/commands/download/${commandId}`
  );

  if (!respuesta.ok) {
    throw new Error("No se pudo descargar el archivo");
  }

  return await leerBlob(respuesta);

}

export function getStoredPath(serverId) {

  const raw = sessionStorage.getItem(PATH_STORAGE_PREFIX + serverId);

  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setStoredPath(serverId, pathStack) {
  sessionStorage.setItem(PATH_STORAGE_PREFIX + serverId, JSON.stringify(pathStack));
}

export function clearStoredPath(serverId) {
  sessionStorage.removeItem(PATH_STORAGE_PREFIX + serverId);
}

export function requestStreamUpload(adminToken, serverId, path) {
  return apiFetch(`/api/transfers/${serverId}/upload`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ filePath: path })
  });
}

export async function uploadStream(adminToken, transferId, archivo) {

  const respuesta = await apiRequest(
    `/api/transfers/upload/${transferId}`,
    {
      method: "PUT",
      headers: {
        ...adminHeaders(adminToken),
        "Content-Type": archivo.type || "application/octet-stream"
      },
      body: archivo
    }
  );

  const datos = await respuesta.json();

  if (!respuesta.ok || !datos.success) {
    throw new Error(datos.message || "No se pudo subir el archivo");
  }

  return datos;

}

async function mensajeDeError(respuesta, porDefecto) {

  try {
    const datos = await respuesta.json();
    return datos.message || porDefecto;
  } catch {
    return porDefecto;
  }

}

async function leerBlob(respuesta) {

  const disposition = respuesta.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="(.+)"/);
  const fileName = match ? match[1] : "archivo";

  const blob = await respuesta.blob();

  return { blob, fileName };

}
