import {
  apiFetch,
  adminHeaders
} from "./apiClient.js";

export function getApplications(
  adminToken,
  serverId
) {
  return apiFetch(
    `/api/server/${serverId}/apps`,
    {
      headers:
        adminHeaders(adminToken)
    }
  );
}

export function createApplication(
  adminToken,
  serverId,
  data
) {
  return apiFetch(
    `/api/server/${serverId}/apps`,
    {
      method: "POST",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body:
        JSON.stringify(data)
    }
  );
}

export function deployApplication(
  adminToken,
  serverId,
  applicationId
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/deploy`,
    {
      method: "POST",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body: "{}"
    }
  );
}

export function applicationAction(
  adminToken,
  serverId,
  applicationId,
  action
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/actions/${action}`,
    {
      method: "POST",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body: "{}"
    }
  );
}

export function createApplicationZipUpload(
  adminToken,
  serverId,
  applicationId,
  prepareCommandId
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/zip-upload`,
    {
      method: "POST",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body:
        JSON.stringify({
          prepareCommandId
        })
    }
  );
}

export function setApplicationDomain(
  adminToken,
  serverId,
  applicationId,
  domain
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/domain`,
    {
      method: "PUT",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body:
        JSON.stringify({
          domain
        })
    }
  );
}

export function replaceApplicationEnv(
  adminToken,
  serverId,
  applicationId,
  env
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/env`,
    {
      method: "PUT",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body:
        JSON.stringify({
          env
        })
    }
  );
}

export function replaceApplicationVolumes(
  adminToken,
  serverId,
  applicationId,
  volumes
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/volumes`,
    {
      method: "PUT",
      headers:
        adminHeaders(
          adminToken,
          true
        ),
      body:
        JSON.stringify({
          volumes
        })
    }
  );
}

export function getApplicationDeployments(
  adminToken,
  serverId,
  applicationId
) {
  return apiFetch(
    `/api/server/${serverId}/apps/${applicationId}/deployments`,
    {
      headers:
        adminHeaders(adminToken)
    }
  );
}

export function getApplicationEvents(
  adminToken,
  serverId,
  commandId,
  after = 0
) {
  return apiFetch(
    `/api/server/${serverId}/commands/${commandId}/events?after=${after}`,
    {
      headers:
        adminHeaders(adminToken)
    }
  );
}

export function getApplicationCommandState(
  adminToken,
  serverId,
  commandId
) {
  return apiFetch(
    `/api/server/${serverId}/commands/${commandId}`,
    {
      headers:
        adminHeaders(adminToken)
    }
  );
}
