const test = require("node:test");
const assert = require("node:assert/strict");

const {
  interpretarSelinux,
  necesitaEtiquetaSelinux,
  etiquetaVolumen
} = require("../src/adapters/selinux");

test("getenforce se interpreta sin importar mayusculas", () => {
  assert.equal(interpretarSelinux("Enforcing\n"), "enforcing");
  assert.equal(interpretarSelinux("Permissive"), "permissive");
  assert.equal(interpretarSelinux("Disabled"), "disabled");
  assert.equal(interpretarSelinux(""), "disabled");
});

test("solo se etiqueta con SELinux activo", () => {
  assert.equal(necesitaEtiquetaSelinux("enforcing"), true);
  assert.equal(necesitaEtiquetaSelinux("permissive"), true);
  assert.equal(necesitaEtiquetaSelinux("disabled"), false);
});

test("la ruta del host recibe :Z", () => {
  assert.equal(
    etiquetaVolumen("/opt/serverhub/caddy/data", "enforcing"),
    "/opt/serverhub/caddy/data:Z"
  );
});

test("sin SELinux la ruta queda intacta", () => {
  assert.equal(
    etiquetaVolumen("/opt/serverhub/caddy/data", "disabled"),
    "/opt/serverhub/caddy/data"
  );
});

test("no se etiqueta dos veces ni se toca una ruta con opciones", () => {
  assert.equal(
    etiquetaVolumen("/opt/serverhub/caddy/data:Z", "enforcing"),
    "/opt/serverhub/caddy/data:Z"
  );

  assert.equal(
    etiquetaVolumen("C:\\serverhub\\data", "enforcing"),
    "C:\\serverhub\\data"
  );
});
