import { apiFetch, adminHeaders } from "./apiClient";

export function listServices(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/services`, {
    headers: adminHeaders(adminToken)
  });
}

export function getServiceDetails(adminToken, serverId, serviceName) {
  return apiFetch(`/api/server/${serverId}/services/details`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ serviceName })
  });
}

function llamarServicio(adminToken, serverId, accion, serviceName) {
  return apiFetch(`/api/server/${serverId}/services/${accion}`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ serviceName })
  });
}

export function startService(adminToken, serverId, serviceName) {
  return llamarServicio(adminToken, serverId, "start", serviceName);
}

export function stopService(adminToken, serverId, serviceName) {
  return llamarServicio(adminToken, serverId, "stop", serviceName);
}

export function restartService(adminToken, serverId, serviceName) {
  return llamarServicio(adminToken, serverId, "restart", serviceName);
}
