import { apiFetch } from "./apiClient";

export function getServers() {
  return apiFetch("/api/server");
}

export function createServer(data) {
  return apiFetch("/api/server", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export function getServerById(id) {
  return apiFetch(`/api/server/${id}`);
}

export function updateServer(id, data) {
  return apiFetch(`/api/server/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export function deleteServer(id) {
  return apiFetch(`/api/server/${id}`, { method: "DELETE" });
}

export function getServerAgent(id) {
  return apiFetch(`/api/server/${id}/agent`);
}

export function getServerMetrics(id) {
  return apiFetch(`/api/server/${id}/metrics`);
}

export function getLatestMetrics(id) {
  return apiFetch(`/api/server/${id}/latest`);
}

export function verifyServerPassword(id, password) {
  return apiFetch(`/api/server/${id}/verify-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
}
