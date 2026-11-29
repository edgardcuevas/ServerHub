const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const installDir = fs.mkdtempSync(path.join(os.tmpdir(), "sh-install-"));
const installConfig = path.join(installDir, "src", "config");
fs.mkdirSync(installConfig, { recursive: true });
fs.writeFileSync(
  path.join(installConfig, "config.json"),
  JSON.stringify({ apiUrl: "https://ejemplo.test", apiFallbackUrls: ["https://respaldo.test"], version: "1.0.0" }, null, 4) + "\n"
);

process.env.SERVERHUB_INSTALL_DIR = installDir;

const {
  compararVersiones,
  validarEntradasTar,
  verificarSha256,
  verificarFirma,
  mezclarConfiguracion,
  MAX_PACKAGE_BYTES
} = require("../src/services/update.service");

test("compararVersiones ordena correctamente", () => {
  assert.strictEqual(compararVersiones("1.0.1", "1.0.0"), 1);
  assert.strictEqual(compararVersiones("1.0.0", "1.0.1"), -1);
  assert.strictEqual(compararVersiones("1.0.0", "1.0.0"), 0);
  assert.strictEqual(compararVersiones("2.0.0", "1.9.9"), 1);
});

test("validarEntradasTar rechaza rutas peligrosas", () => {
  assert.strictEqual(
    validarEntradasTar(["./src/index.js", "package.json"]),
    true
  );
  assert.strictEqual(
    validarEntradasTar(["/etc/passwd"]),
    false
  );
  assert.strictEqual(
    validarEntradasTar(["../secreto"]),
    false
  );
  assert.strictEqual(
    validarEntradasTar(["src/../config/x"]),
    false
  );
});

test("verificarSha256 distingue correcto de incorrecto", () => {
  const bytes = Buffer.from("hola");
  const real = crypto.createHash("sha256").update(bytes).digest("hex");
  assert.strictEqual(verificarSha256(bytes, real), true);
  assert.strictEqual(
    verificarSha256(bytes, "0".repeat(64)),
    false
  );
  assert.strictEqual(
    verificarSha256(bytes, "corto"),
    false
  );
});

test("verificarFirma valida la firma Ed25519", () => {
  const par = crypto.generateKeyPairSync("ed25519");
  const bytes = Buffer.from("paquete");
  const firma = crypto.sign(null, bytes, par.privateKey).toString("base64");
  const publica = par.publicKey.export({ type: "spki", format: "pem" });
  assert.strictEqual(
    verificarFirma(bytes, firma, publica),
    true
  );
  assert.strictEqual(
    verificarFirma(bytes, "firmamala", publica),
    false
  );
  const firmaFalsa = Buffer.from("x").toString("base64");
  assert.strictEqual(
    verificarFirma(bytes, firmaFalsa, publica),
    false
  );
});

test("mezclarConfiguracion conserva apiUrl y cambia version", () => {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "sh-stage-"));
  const configDir = path.join(staging, "src", "config");
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(
    path.join(configDir, "config.json"),
    JSON.stringify({ apiUrl: "http://localhost:3000", version: "1.0.0" }, null, 4) + "\n"
  );

  mezclarConfiguracion(staging, "1.0.1");

  const resultado = JSON.parse(
    fs.readFileSync(path.join(configDir, "config.json"), "utf8")
  );

  assert.strictEqual(resultado.apiUrl, "https://ejemplo.test");
  assert.deepStrictEqual(resultado.apiFallbackUrls, ["https://respaldo.test"]);
  assert.strictEqual(resultado.version, "1.0.1");

  fs.rmSync(staging, { recursive: true, force: true });
});

test("MAX_PACKAGE_BYTES es razonable", () => {
  assert.ok(MAX_PACKAGE_BYTES >= 1024 * 1024);
});
