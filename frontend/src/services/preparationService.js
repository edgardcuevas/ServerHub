import { apiFetch, adminHeaders } from "./apiClient.js";

export function getPreparationState(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/preparation`, {
    headers: adminHeaders(adminToken)
  });
}

export function startPreparation(adminToken, serverId, mode = "FULL") {
  return apiFetch(`/api/server/${serverId}/preparation`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ mode })
  });
}

export function retryPreparationStep(adminToken, serverId, step) {
  return apiFetch(
    `/api/server/${serverId}/preparation/steps/${step}/retry`,
    {
      method: "POST",
      headers: adminHeaders(adminToken, true),
      body: JSON.stringify({})
    }
  );
}

export function getPreparationEvents(
  adminToken,
  serverId,
  commandId,
  after = 0
) {
  return apiFetch(
    `/api/server/${serverId}/commands/${commandId}/events?after=${after}`,
    {
      headers: adminHeaders(adminToken)
    }
  );
}
