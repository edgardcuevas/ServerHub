const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  compararVersiones,
  construirPaquete,
  leerClavePrivada,
  firmar,
  actualizarManifiesto
} = require("../scripts/publish-update.js");

test("compararVersiones ordena versiones", () => {
  assert.strictEqual(compararVersiones("1.0.1", "1.0.0"), 1);
  assert.strictEqual(compararVersiones("1.0.0", "1.0.1"), -1);
});

test("firmar y manifiesto roundtrip", () => {
  const par = crypto.generateKeyPairSync("ed25519");
  const privPath = path.join(os.tmpdir(), "pk.pem");
  const privPem = par.privateKey.export({ type: "pkcs8", format: "pem" });
  fs.writeFileSync(privPath, privPem);

  const clave = leerClavePrivada(privPath);
  const bytes = Buffer.from("datos");
  const firma = firmar(bytes, clave);
  assert.ok(
    crypto.verify(null, bytes, par.publicKey, Buffer.from(firma, "base64"))
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sh-manifest-"));
  const ruta = path.join(dir, "manifest.json");
  actualizarManifiesto(ruta, {
    version: "1.0.1",
    file: "serverhub-agent-1.0.1.tar.gz",
    sha256: "a".repeat(64),
    signature: firma,
    publishedAt: "2026-11-12T00:00:00.000Z"
  });
  const manifiesto = JSON.parse(fs.readFileSync(ruta, "utf8"));
  assert.strictEqual(manifiesto.latest, "1.0.1");
  assert.ok(manifiesto.versions["1.0.1"]);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(privPath, { force: true });
});

test("construirPaquete genera un tar.gz", async () => {
  const salida = await construirPaquete("1.0.2");
  assert.ok(fs.existsSync(salida));
  assert.ok(salida.endsWith(".tar.gz"));
  fs.rmSync(salida, { force: true });
});
