import { apiFetch } from "./apiClient";

export function createRegistrationKey(serverId) {
  return apiFetch("/api/registration-keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ serverId })
  });
}

export function getKeys() {
  return apiFetch("/api/registration-keys");
}
