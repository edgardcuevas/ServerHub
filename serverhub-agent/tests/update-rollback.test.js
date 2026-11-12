const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  leerArgumentos,
  esSano,
  restaurar
} = require("../scripts/update-rollback.js");

test("leerArgumentos parsea claves y valores", () => {
  const args = leerArgumentos([
    "--install-dir",
    "/opt/agent",
    "--self"
  ]);
  assert.strictEqual(args["install-dir"], "/opt/agent");
  assert.strictEqual(args.self, true);
});

test("esSano acepta un marcador valido", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sh-marker-"));
  const marcador = path.join(dir, "agent-started.json");
  fs.writeFileSync(
    marcador,
    JSON.stringify({ version: "1.0.1", startedAt: 1000 })
  );
  assert.strictEqual(esSano(marcador, "1.0.1", 500), true);
  assert.strictEqual(esSano(marcador, "1.0.1", 2000), false);
  assert.strictEqual(esSano(marcador, "1.0.0", 500), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("restaurar copia el respaldo y lo consume", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sh-restore-"));
  const install = path.join(root, "install");
  const backup = path.join(root, "backup");
  fs.mkdirSync(install);
  fs.writeFileSync(path.join(install, "a.txt"), "nuevo");
  fs.mkdirSync(backup);
  fs.writeFileSync(path.join(backup, "a.txt"), "viejo");

  const ok = restaurar(install, backup);
  assert.strictEqual(ok, true);
  assert.strictEqual(
    fs.readFileSync(path.join(install, "a.txt"), "utf8"),
    "viejo"
  );
  assert.strictEqual(fs.existsSync(backup), false);
  fs.rmSync(root, { recursive: true, force: true });
});
