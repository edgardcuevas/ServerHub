import { apiFetch } from "./apiClient";

export function getTechnologyDiscovery(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/technologies/discovery`, {
    headers: { "x-admin-session": adminToken }
  });
}
