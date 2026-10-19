import { apiFetch, adminHeaders } from "./apiClient";

export function listProcesses(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/processes`, {
    headers: adminHeaders(adminToken)
  });
}

export function killProcess(adminToken, serverId, pid) {
  return apiFetch(`/api/server/${serverId}/processes/kill`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ pid })
  });
}

export function getProcessDetails(adminToken, serverId, pid) {
  return apiFetch(`/api/server/${serverId}/processes/details`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ pid })
  });
}

export function getProcessTree(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/processes/tree`, {
    headers: adminHeaders(adminToken)
  });
}

export function classifyProcess(adminToken, serverId, pid) {
  return apiFetch(`/api/server/${serverId}/processes/classify`, {
    method: "POST",
    headers: adminHeaders(adminToken, true),
    body: JSON.stringify({ pid })
  });
}

export function rebootServer(adminToken, serverId) {
  return apiFetch(`/api/server/${serverId}/system/reboot`, {
    method: "POST",
    headers: adminHeaders(adminToken)
  });
}
