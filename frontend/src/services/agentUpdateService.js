import { apiFetch, adminHeaders } from "./apiClient";

export function getAgentUpdateState(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/agent/update`, {
    headers: adminHeaders(adminToken)
  });
}

export function requestAgentUpdate(
  adminToken,
  serverId,
  version,
  rollback = false
) {
  return apiFetch(`/api/server/${serverId}/agent/update`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({
      version,
      rollback
    })
  });
}
