import { apiFetch } from "./apiClient";

export function getActiveAlerts() {
  return apiFetch("/api/alerts/active");
}

export function getAlerts() {
  return apiFetch("/api/alerts");
}
