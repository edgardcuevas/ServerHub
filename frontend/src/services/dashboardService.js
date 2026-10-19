import { apiFetch } from "./apiClient";

export function getDashboard() {
  return apiFetch("/api/dashboard");
}
