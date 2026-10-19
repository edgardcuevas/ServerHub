import { apiFetch } from "./apiClient";

const STORAGE_PREFIX = "sh_admin_session_";

export function createAdminSession(serverId, password) {
  return apiFetch(`/api/server/${serverId}/admin-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
}

export function logoutAdminSession(serverId, sessionToken) {
  return apiFetch(`/api/server/${serverId}/admin-session/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: sessionToken })
  });
}

export function getStoredAdminSession(serverId) {

  const raw = sessionStorage.getItem(STORAGE_PREFIX + serverId);

  if (!raw) return null;

  const sesion = JSON.parse(raw);

  if (new Date(sesion.expiresAt).getTime() <= Date.now()) {
    sessionStorage.removeItem(STORAGE_PREFIX + serverId);
    return null;
  }

  return sesion;
}

export function setStoredAdminSession(serverId, session) {
  sessionStorage.setItem(STORAGE_PREFIX + serverId, JSON.stringify(session));
}

export function clearStoredAdminSession(serverId) {
  sessionStorage.removeItem(STORAGE_PREFIX + serverId);
}
