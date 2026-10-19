import API_URL from "../config/api";

const CSRF_COOKIE = "sh_csrf";

const CSRF_HEADER = "X-CSRF-Token";

const CSRF_EXEMPT = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/refresh"
]);

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * El token CSRF vive en memoria: no es un secreto, pero
 * tampoco hace falta persistirlo. Si la pagina se recarga, se
 * recupera de la cookie `sh_csrf` (legible, no httpOnly).
 */
let csrfToken = null;

let refreshEnCurso = null;

export function setCsrfToken(token) {

  csrfToken =
    typeof token === "string" && token
      ? token
      : null;

}

/**
 * Cabeceras de los servicios que exigen una sesion
 * administrativa ademas de la sesion de usuario.
 */
export function adminHeaders(adminToken, conJson = false) {

  const headers = { "x-admin-session": adminToken };

  if (conJson) headers["Content-Type"] = "application/json";

  return headers;

}

export function getCsrfToken() {

  return csrfToken || leerCookieCsrf();

}

function leerCookieCsrf() {

  if (typeof document === "undefined") return null;

  const patron = new RegExp(
    `(?:^|;\\s*)${CSRF_COOKIE}=([^;]+)`
  );

  const coincidencia = document.cookie.match(patron);

  return coincidencia
    ? decodeURIComponent(coincidencia[1])
    : null;

}

function urlCompleta(ruta) {

  return /^https?:\/\//i.test(ruta)
    ? ruta
    : `${API_URL}${ruta}`;

}

export async function apiFetch(ruta, opciones = {}, control = {}) {

  const respuesta = await peticion(
    ruta,
    opciones,
    false,
    control
  );

  if (
    respuesta.status === 401 &&
    !CSRF_EXEMPT.has(ruta)
  ) {
    return null;
  }

  return await respuesta.json();

}

/**
 * Variante de bajo nivel: devuelve la `Response` sin parsear.
 * La usan las descargas (blob + cabeceras) y las subidas.
 */
export function apiRequest(ruta, opciones = {}) {

  return peticion(ruta, opciones);

}

async function peticion(ruta, opciones, reintentado = false, control = {}) {

  const method = (opciones.method || "GET").toUpperCase();

  const headers = new Headers(opciones.headers || {});

  const token = getCsrfToken();

  if (token && !SAFE_METHODS.has(method)) {
    headers.set(CSRF_HEADER, token);
  }

  const respuesta = await fetch(urlCompleta(ruta), {
    ...opciones,
    method,
    headers,
    credentials: "include"
  });

  if (
    respuesta.status !== 401 ||
    reintentado ||
    control.sinReintento ||
    CSRF_EXEMPT.has(ruta)
  ) {
    return respuesta;
  }

  const refrescado = await refrescarSesion();

  if (!refrescado) {
    redirigirAlLogin();
    return respuesta;
  }

  return peticion(ruta, opciones, true, control);

}

/**
 * Una sola promesa compartida: varias peticiones que reciben
 * 401 a la vez no lanzan varios refresh y no rotan el token
 * dos veces (el segundo se detectaria como reutilizacion).
 */
function refrescarSesion() {

  if (!refreshEnCurso) {

    const headers = {};

    const token = getCsrfToken();

    if (token) headers[CSRF_HEADER] = token;

    refreshEnCurso = fetch(
      urlCompleta("/api/auth/refresh"),
      {
        method: "POST",
        headers,
        credentials: "include"
      }
    )
      .then(async (respuesta) => {

        if (!respuesta.ok) return false;

        const datos = await respuesta.json().catch(() => null);

        if (datos?.csrfToken) setCsrfToken(datos.csrfToken);

        return true;

      })
      .catch(() => false)
      .finally(() => {

        refreshEnCurso = null;

      });

  }

  return refreshEnCurso;

}

function redirigirAlLogin() {

  if (typeof window === "undefined") return;

  if (window.location.pathname === "/login") return;

  window.location.href = "/login";

}

/**
 * Compatibilidad con los servicios que aun construyen su
 * propio `fetch` (se migran en 2.3b). Ya no toca localStorage.
 */
export async function handleResponse(respuesta) {

  if (respuesta.status === 401) {

    redirigirAlLogin();

    return null;

  }

  return await respuesta.json();

}
