import {
  test,
  beforeEach,
  afterEach
} from "node:test";

import assert from "node:assert/strict";

import {
  apiFetch,
  apiRequest,
  adminHeaders,
  getCsrfToken,
  setCsrfToken
} from "../../src/services/apiClient.js";

const BASE_URL = "http://localhost:3000";

const CSRF = "a".repeat(64);

const CSRF_NUEVO = "b".repeat(64);

let fetchOriginal;

function respuestaJson(datos, status = 200) {

  return new Response(
    JSON.stringify(datos),
    {
      status,
      headers: {
        "Content-Type": "application/json"
      }
    }
  );

}

beforeEach(() => {

  fetchOriginal = globalThis.fetch;

  setCsrfToken(null);

  globalThis.document = {
    cookie: ""
  };

});

afterEach(() => {

  globalThis.fetch = fetchOriginal;

  setCsrfToken(null);

  delete globalThis.document;

  delete globalThis.window;

});

test("apiFetch usa la base, credentials y devuelve el JSON", async () => {

  let capturada;

  globalThis.fetch = async (url, options) => {

    capturada = {
      url,
      options
    };

    return respuestaJson({
      success: true
    });

  };

  const datos =
    await apiFetch("/api/server");

  assert.equal(
    capturada.url,
    BASE_URL + "/api/server"
  );

  assert.equal(
    capturada.options.method,
    "GET"
  );

  assert.equal(
    capturada.options.credentials,
    "include"
  );

  assert.equal(
    capturada.options.headers.has("X-CSRF-Token"),
    false
  );

  assert.deepEqual(
    datos,
    {
      success: true
    }
  );

});

test("las peticiones que mutan llevan CSRF y las seguras no", async () => {

  const cabeceras = [];

  globalThis.fetch = async (url, options) => {

    cabeceras.push(options.headers);

    return respuestaJson({
      success: true
    });

  };

  setCsrfToken(CSRF);

  await apiFetch(
    "/api/server",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: "{}"
    }
  );

  await apiFetch("/api/server");

  assert.equal(
    cabeceras[0].get("X-CSRF-Token"),
    CSRF
  );

  assert.equal(
    cabeceras[0].get("Content-Type"),
    "application/json"
  );

  assert.equal(
    cabeceras[1].has("X-CSRF-Token"),
    false
  );

});

test("el CSRF en memoria gana y la cookie se usa como respaldo", () => {

  globalThis.document.cookie =
    "otra=1; sh_csrf=abc%20123";

  assert.equal(
    getCsrfToken(),
    "abc 123"
  );

  setCsrfToken(CSRF);

  assert.equal(
    getCsrfToken(),
    CSRF
  );

});

test("un 401 refresca una sola vez y reintenta las peticiones", async () => {

  let normales = 0;

  let refrescos = 0;

  let refrescado = false;

  globalThis.fetch = async (url) => {

    if (
      url ===
      BASE_URL + "/api/auth/refresh"
    ) {

      refrescos += 1;

      refrescado = true;

      return respuestaJson({
        csrfToken: CSRF_NUEVO
      });

    }

    normales += 1;

    if (!refrescado) {

      return respuestaJson(
        {
          message:
            "sesion caducada"
        },
        401
      );

    }

    return respuestaJson({
      ok: true
    });

  };

  const [servidores, alertas] =
    await Promise.all([
      apiFetch("/api/server"),
      apiFetch("/api/alerts")
    ]);

  assert.deepEqual(
    servidores,
    {
      ok: true
    }
  );

  assert.deepEqual(
    alertas,
    {
      ok: true
    }
  );

  assert.equal(
    refrescos,
    1,
    "las peticiones concurrentes deben compartir un solo refresh"
  );

  assert.equal(
    normales,
    4,
    "cada peticion se reintenta una vez"
  );

  assert.equal(
    getCsrfToken(),
    CSRF_NUEVO
  );

});

test("un 401 en login no dispara refresh y devuelve el mensaje", async () => {

  let llamadas = 0;

  globalThis.fetch = async () => {

    llamadas += 1;

    return respuestaJson(
      {
        message:
          "Credenciales inválidas"
      },
      401
    );

  };

  const datos =
    await apiFetch(
      "/api/auth/login",
      {
        method:
          "POST"
      }
    );

  assert.equal(
    llamadas,
    1
  );

  assert.equal(
    datos.message,
    "Credenciales inválidas"
  );

});

test("si el refresh falla, devuelve null y redirige al login", async () => {

  let refrescos = 0;

  globalThis.window = {
    location: {
      pathname:
        "/dashboard",
      href:
        ""
    }
  };

  globalThis.fetch = async (url) => {

    if (
      url ===
      BASE_URL + "/api/auth/refresh"
    ) {

      refrescos += 1;

      return respuestaJson(
        {
          message:
            "Refresh token inválido"
        },
        401
      );

    }

    return respuestaJson(
      {
        message:
          "no autorizado"
      },
      401
    );

  };

  const datos =
    await apiFetch("/api/server");

  assert.equal(
    datos,
    null
  );

  assert.equal(
    refrescos,
    1
  );

  assert.equal(
    globalThis.window.location.href,
    "/login"
  );

});

test("apiRequest devuelve la respuesta sin parsear", async () => {

  globalThis.fetch = async () =>
    new Response(
      "binario",
      {
        status: 201,
        headers: {
          "X-Transfer-Id":
            "abc"
        }
      }
    );

  const respuesta =
    await apiRequest("/api/transfers/upload/x");

  assert.equal(
    respuesta.status,
    201
  );

  assert.equal(
    respuesta.headers.get("X-Transfer-Id"),
    "abc"
  );

  assert.equal(
    await respuesta.text(),
    "binario"
  );

});

test("adminHeaders compone la cabecera de sesion administrativa", () => {

  assert.deepEqual(
    adminHeaders("token"),
    {
      "x-admin-session":
        "token"
    }
  );

  assert.deepEqual(
    adminHeaders("token", true),
    {
      "x-admin-session":
        "token",
      "Content-Type":
        "application/json"
    }
  );

});
