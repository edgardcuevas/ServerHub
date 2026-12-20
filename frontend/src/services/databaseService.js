import {
  apiFetch,
  adminHeaders
} from "./apiClient.js";

async function request(
  adminToken,
  serverId,
  path,
  options = {}
) {
  const response = await apiFetch(
    `/api/server/${serverId}/databases${path}`,
    {
      ...options,
      headers: {
        ...adminHeaders(
          adminToken,
          Boolean(options.body)
        ),
        ...options.headers
      }
    }
  );
  if (!response?.success) {
    throw new Error(
      response?.message ||
        "No se pudo completar la operación de bases de datos"
    );
  }
  return response;
}

export function getDatabases(adminToken, serverId) {
  return request(adminToken, serverId, "");
}

export function createDatabase(
  adminToken,
  serverId,
  database
) {
  return request(adminToken, serverId, "", {
    method: "POST",
    body: JSON.stringify(database)
  });
}

export function databaseAction(
  adminToken,
  serverId,
  databaseId,
  action
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/actions/${action}`,
    {
      method: "POST",
      body: "{}"
    }
  );
}

export function retryDatabase(
  adminToken,
  serverId,
  databaseId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/retry`,
    {
      method: "POST",
      body: "{}"
    }
  );
}

export function removeDatabase(
  adminToken,
  serverId,
  databaseId,
  confirmation
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}`,
    {
      method: "DELETE",
      body: JSON.stringify({ confirmation })
    }
  );
}

export function getDatabaseBackups(
  adminToken,
  serverId,
  databaseId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/backups`
  );
}

export function createDatabaseBackup(
  adminToken,
  serverId,
  databaseId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/backups`,
    {
      method: "POST",
      body: "{}"
    }
  );
}

export function requestDatabaseBackupDownload(
  adminToken,
  serverId,
  databaseId,
  backupId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/backups/${backupId}/download`,
    {
      method: "POST",
      body: "{}"
    }
  );
}

export function restoreDatabaseBackup(
  adminToken,
  serverId,
  databaseId,
  backupId,
  confirmation
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/backups/${backupId}/restore`,
    {
      method: "POST",
      body: JSON.stringify({ confirmation })
    }
  );
}

export function connectApplicationToDatabase(
  adminToken,
  serverId,
  databaseId,
  applicationId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/applications/${applicationId}`,
    {
      method: "POST",
      body: "{}"
    }
  );
}

export function disconnectApplicationFromDatabase(
  adminToken,
  serverId,
  databaseId,
  applicationId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/applications/${applicationId}`,
    {
      method: "DELETE"
    }
  );
}

export function getDatabaseApplications(
  adminToken,
  serverId,
  databaseId
) {
  return request(
    adminToken,
    serverId,
    `/${databaseId}/applications`
  );
}
