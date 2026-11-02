import { apiFetch } from "./apiClient";

export function getNotificationChannels() {
  return apiFetch("/api/notification-channels");
}

export function getNotificationCapabilities() {
  return apiFetch("/api/notification-channels/capabilities");
}

export function createNotificationChannel(data) {
  return apiFetch("/api/notification-channels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export function updateNotificationChannel(id, data) {
  return apiFetch(`/api/notification-channels/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export function deleteNotificationChannel(id) {
  return apiFetch(`/api/notification-channels/${id}`, {
    method: "DELETE"
  });
}

export function testNotificationChannel(id) {
  return apiFetch(`/api/notification-channels/${id}/test`, {
    method: "POST"
  });
}
