import {
  apiFetch,
  setCsrfToken
} from "./apiClient";

export async function login(email, password) {

  const datos = await apiFetch(
    "/api/auth/login",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email,
        password
      })
    }
  );

  if (datos?.csrfToken) setCsrfToken(datos.csrfToken);

  return datos;

}

export async function register(name, email, password) {

  return await apiFetch(
    "/api/auth/register",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name,
        email,
        password
      })
    }
  );

}

export async function logout() {

  const datos = await apiFetch(
    "/api/auth/logout",
    { method: "POST" }
  );

  setCsrfToken(null);

  return datos;

}

export async function getProfile({ sinReintento = false } = {}) {

  return await apiFetch(
    "/api/auth/profile",
    {},
    { sinReintento }
  );

}
