import {
  test,
  beforeEach,
  afterEach
} from "node:test";

import assert from "node:assert/strict";

import {
  getPreparationEvents,
  getPreparationState,
  retryPreparationStep,
  startPreparation
} from "../../src/services/preparationService.js";

import {
  setCsrfToken
} from "../../src/services/apiClient.js";

const BASE_URL = "http://localhost:3000";

const CSRF = "c".repeat(64);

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

  globalThis.document = {
    cookie: ""
  };

  setCsrfToken(CSRF);

});

afterEach(() => {

  globalThis.fetch = fetchOriginal;

  setCsrfToken(null);

  delete globalThis.document;

});

function capturar(llamadas) {

  globalThis.fetch = async (url, options) => {

    llamadas.push({ url, options });

    return respuestaJson({ success: true });

  };

}

test("getPreparationState consulta el estado con la sesion administrativa", async () => {

  const llamadas = [];

  capturar(llamadas);

  const datos = await getPreparationState("token", "srv-1");

  assert.equal(llamadas[0].url, `${BASE_URL}/api/server/srv-1/preparation`);

  assert.equal(llamadas[0].options.method, "GET");

  assert.equal(llamadas[0].options.headers.get("x-admin-session"), "token");

  assert.deepEqual(datos, { success: true });

});

test("startPreparation envia el modo por POST con CSRF", async () => {

  const llamadas = [];

  capturar(llamadas);

  await startPreparation("token", "srv-1", "INSPECT");

  assert.equal(llamadas[0].url, `${BASE_URL}/api/server/srv-1/preparation`);

  assert.equal(llamadas[0].options.method, "POST");

  assert.equal(llamadas[0].options.headers.get("x-admin-session"), "token");

  assert.equal(llamadas[0].options.headers.get("Content-Type"), "application/json");

  assert.equal(llamadas[0].options.headers.get("X-CSRF-Token"), CSRF);

  assert.deepEqual(JSON.parse(llamadas[0].options.body), { mode: "INSPECT" });

});

test("startPreparation usa FULL por defecto", async () => {

  const llamadas = [];

  capturar(llamadas);

  await startPreparation("token", "srv-1");

  assert.deepEqual(JSON.parse(llamadas[0].options.body), { mode: "FULL" });

});

test("retryPreparationStep apunta al paso indicado", async () => {

  const llamadas = [];

  capturar(llamadas);

  await retryPreparationStep("token", "srv-1", "docker");

  assert.equal(
    llamadas[0].url,
    `${BASE_URL}/api/server/srv-1/preparation/steps/docker/retry`
  );

  assert.equal(llamadas[0].options.method, "POST");

  assert.equal(llamadas[0].options.headers.get("X-CSRF-Token"), CSRF);

});

test("getPreparationEvents envia el cursor after", async () => {

  const llamadas = [];

  capturar(llamadas);

  await getPreparationEvents("token", "srv-1", "cmd-9", 42);

  assert.equal(
    llamadas[0].url,
    `${BASE_URL}/api/server/srv-1/commands/cmd-9/events?after=42`
  );

  assert.equal(llamadas[0].options.method, "GET");

  assert.equal(llamadas[0].options.headers.get("x-admin-session"), "token");

});
