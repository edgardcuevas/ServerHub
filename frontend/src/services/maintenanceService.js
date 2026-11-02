import { apiFetch } from "./apiClient";

export function getMaintenanceWindows(serverId) {
  return apiFetch(`/api/server/${serverId}/maintenance-windows`);
}

export function createMaintenanceWindow(serverId, data) {
  return apiFetch(`/api/server/${serverId}/maintenance-windows`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export function deleteMaintenanceWindow(serverId, windowId) {
  return apiFetch(
    `/api/server/${serverId}/maintenance-windows/${windowId}`,
    { method: "DELETE" }
  );
}
