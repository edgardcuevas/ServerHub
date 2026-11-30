import {
  test,
  beforeEach,
  afterEach
} from "node:test";

import assert
  from "node:assert/strict";

import {
  applicationAction,
  createApplication,
  createApplicationZipUpload,
  deployApplication,
  getApplicationCommandState,
  getApplicationEvents,
  getApplications
} from "../../src/services/applicationService.js";

import {
  setCsrfToken
} from "../../src/services/apiClient.js";

const BASE_URL =
  "http://localhost:3000";
const CSRF =
  "c".repeat(64);

let fetchOriginal;

beforeEach(() => {
  fetchOriginal =
    globalThis.fetch;
  globalThis.document = {
    cookie: ""
  };
  setCsrfToken(CSRF);
});

afterEach(() => {
  globalThis.fetch =
    fetchOriginal;
  setCsrfToken(null);
  delete globalThis.document;
});

function capture(calls) {
  globalThis.fetch =
    async (url, options) => {
      calls.push({
        url,
        options
      });
      return new Response(
        JSON.stringify({
          success: true
        }),
        {
          status: 200,
          headers: {
            "Content-Type":
              "application/json"
          }
        }
      );
    };
}

test("getApplications usa la ruta administrativa", async () => {
  const calls = [];
  capture(calls);

  await getApplications(
    "admin-token",
    "12"
  );

  assert.equal(
    calls[0].url,
    `${BASE_URL}/api/server/12/apps`
  );
  assert.equal(
    calls[0].options.headers.get(
      "x-admin-session"
    ),
    "admin-token"
  );
});

test("createApplication envia datos JSON con CSRF", async () => {
  const calls = [];
  capture(calls);

  await createApplication(
    "admin-token",
    "12",
    {
      name: "demo",
      sourceType: "IMAGE",
      source: "nginx:alpine"
    }
  );

  assert.equal(
    calls[0].options.method,
    "POST"
  );
  assert.equal(
    calls[0].options.headers.get(
      "X-CSRF-Token"
    ),
    CSRF
  );
  assert.deepEqual(
    JSON.parse(
      calls[0].options.body
    ),
    {
      name: "demo",
      sourceType: "IMAGE",
      source: "nginx:alpine"
    }
  );
});

test("deployApplication y applicationAction usan rutas parametrizadas", async () => {
  const calls = [];
  capture(calls);

  await deployApplication(
    "admin-token",
    "12",
    "7"
  );
  await applicationAction(
    "admin-token",
    "12",
    "7",
    "restart"
  );

  assert.equal(
    calls[0].url,
    `${BASE_URL}/api/server/12/apps/7/deploy`
  );
  assert.equal(
    calls[1].url,
    `${BASE_URL}/api/server/12/apps/7/actions/restart`
  );
});

test("createApplicationZipUpload usa el endpoint protegido y el comando de preparación", async () => {
  const calls = [];
  capture(calls);

  await createApplicationZipUpload(
    "admin-token",
    "12",
    "7",
    99
  );

  assert.equal(
    calls[0].url,
    `${BASE_URL}/api/server/12/apps/7/zip-upload`
  );
  assert.equal(
    calls[0].options.headers.get(
      "X-CSRF-Token"
    ),
    CSRF
  );
  assert.deepEqual(
    JSON.parse(calls[0].options.body),
    {
      prepareCommandId: 99
    }
  );
});

test("eventos de comando y estado usan el cursor y la sesión administrativa", async () => {
  const calls = [];
  capture(calls);

  await getApplicationEvents(
    "admin-token",
    "12",
    "99",
    14
  );
  await getApplicationCommandState(
    "admin-token",
    "12",
    "99"
  );

  assert.equal(
    calls[0].url,
    `${BASE_URL}/api/server/12/commands/99/events?after=14`
  );
  assert.equal(
    calls[1].url,
    `${BASE_URL}/api/server/12/commands/99`
  );
  assert.equal(
    calls[0].options.headers.get(
      "x-admin-session"
    ),
    "admin-token"
  );
});
