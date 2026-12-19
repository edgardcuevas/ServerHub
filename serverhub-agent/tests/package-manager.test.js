const test = require("node:test");
const assert = require("node:assert/strict");

const {
  gestorDeFamilia,
  mapearArquitecturaDocker,
  crearPlanActualizacion,
  crearPlanDocker,
  dockerOperativo,
  interpretarNecesitaReinicio,
  PAQUETES_DOCKER
} = require("../src/adapters/package-manager");

test("cada familia usa su gestor de paquetes", () => {
  assert.equal(gestorDeFamilia("ubuntu"), "apt");
  assert.equal(gestorDeFamilia("debian"), "apt");
  assert.equal(gestorDeFamilia("fedora"), "dnf");
  assert.equal(gestorDeFamilia("rocky"), "dnf");
  assert.equal(gestorDeFamilia("arch"), null);
});

test("apt actualiza el indice antes de subir paquetes", () => {
  const pasos = crearPlanActualizacion("ubuntu");

  assert.equal(pasos.length, 2);
  assert.deepEqual(pasos[0].args, [
    "update",
    "-o",
    "APT::Sandbox::User=root"
  ]);
  assert.ok(pasos[1].args.includes("upgrade"));
  // apt necesita forzar root para su sandbox interna.
  assert.ok(pasos[0].args.includes("APT::Sandbox::User=root"));
  assert.ok(pasos[1].args.includes("APT::Sandbox::User=root"));
  assert.equal(pasos[1].env.DEBIAN_FRONTEND, "noninteractive");
  assert.equal(pasos[1].env.NEEDRESTART_MODE, "a");
});

test("dnf hace una sola actualizacion no interactiva", () => {
  const pasos = crearPlanActualizacion("fedora");

  assert.equal(pasos.length, 1);
  assert.equal(pasos[0].comando, "dnf");
  assert.deepEqual(pasos[0].args, ["-y", "upgrade", "--refresh"]);
});

test("una familia sin gestor no produce comandos", () => {
  assert.deepEqual(crearPlanActualizacion("arch"), []);
});

test("las descargas de paquetes tienen una hora de margen", () => {
  const pasos = [
    ...crearPlanActualizacion("ubuntu"),
    ...crearPlanActualizacion("fedora"),
    ...crearPlanDocker({
      family: "fedora",
      codename: "45",
      architecture: "x64"
    }).pasos
  ];

  // Un espejo lento puede pasar de los 20 minutos por defecto (visto
  // con dnf en la campana real): todos los comandos de paquetes llevan
  // su propio limite de una hora.
  for (const paso of pasos) {
    assert.equal(paso.timeoutMs, 60 * 60 * 1000);
  }
});

test("la arquitectura de Node se traduce a la de Docker", () => {
  assert.equal(mapearArquitecturaDocker("x64"), "amd64");
  assert.equal(mapearArquitecturaDocker("arm64"), "arm64");
  assert.equal(mapearArquitecturaDocker("arm"), "armhf");
  assert.equal(mapearArquitecturaDocker("riscv64"), "riscv64");
});

test("el repositorio apt de Docker lleva arquitectura y codename", () => {
  const plan = crearPlanDocker({
    family: "ubuntu",
    codename: "noble",
    architecture: "x64"
  });

  assert.equal(plan.soportado, true);
  assert.match(
    plan.archivoRepo.contenido,
    /^deb \[arch=amd64 signed-by=\/etc\/apt\/keyrings\/docker\.asc\] /
  );
  assert.match(
    plan.archivoRepo.contenido,
    /download\.docker\.com\/linux\/ubuntu noble stable/
  );

  assert.ok(
    plan.pasos[0].args.includes("curl")
  );

  const instalacion = plan.pasos.at(-1);

  assert.equal(instalacion.comando, "apt-get");
  for (const paquete of PAQUETES_DOCKER) {
    assert.ok(instalacion.args.includes(paquete));
  }
  assert.ok(instalacion.args.includes("APT::Sandbox::User=root"));
});

test("el repositorio dnf4 de Docker usa config-manager --add-repo", () => {
  const plan = crearPlanDocker({
    family: "fedora",
    codename: "40",
    architecture: "arm64"
  });

  assert.equal(plan.soportado, true);
  assert.equal(plan.archivoRepo, null);

  assert.equal(plan.pasos[0].args.at(-1), "dnf-plugins-core");

  const repo = plan.pasos.find(
    (paso) => paso.args.includes("--add-repo")
  );

  assert.ok(repo);
  assert.deepEqual(repo.args.slice(0, 2), ["config-manager", "--add-repo"]);
  assert.match(
    repo.args.at(-1),
    /download\.docker\.com\/linux\/fedora\/docker-ce\.repo$/
  );
});

test("el repositorio dnf5 de Docker usa config-manager addrepo", () => {
  const plan = crearPlanDocker({
    family: "fedora",
    codename: "45",
    architecture: "x64"
  });

  assert.equal(plan.soportado, true);
  assert.equal(plan.archivoRepo, null);
  assert.equal(plan.pasos[0].args.at(-1), "dnf5-plugins");

  const repo = plan.pasos.find(
    (paso) => paso.args.includes("addrepo")
  );

  assert.ok(repo);
  assert.deepEqual(repo.args.slice(0, 2), ["config-manager", "addrepo"]);
  assert.equal(
    repo.args.at(-1),
    "--from-repofile=https://download.docker.com/linux/fedora/docker-ce.repo"
  );
});

test("dnf5 se detecta por release cuando el codename es textual", () => {
  const plan = crearPlanDocker({
    family: "fedora",
    codename: "Forty Five",
    release: "45",
    architecture: "x64"
  });

  const repo = plan.pasos.find(
    (paso) => paso.args.includes("addrepo")
  );

  assert.ok(repo);
  assert.equal(plan.pasos[0].args.at(-1), "dnf5-plugins");
});

test("una familia sin repositorio oficial queda fuera", () => {
  const plan = crearPlanDocker({
    family: "arch",
    codename: null,
    architecture: "x64"
  });

  assert.equal(plan.soportado, false);
  assert.equal(plan.pasos.length, 0);
});

test("apt sin codename no inventa un repositorio", () => {
  const plan = crearPlanDocker({
    family: "ubuntu",
    codename: null,
    architecture: "x64"
  });

  assert.equal(plan.soportado, false);
  assert.match(plan.motivo, /codename/);
});

test("Docker solo cuenta como operativo con Compose", () => {
  assert.equal(
    dockerOperativo({
      version: "Docker version 27.0.0",
      compose: "Docker Compose version v2.29.0"
    }),
    true
  );

  assert.equal(
    dockerOperativo({
      version: "Docker version 27.0.0",
      compose: ""
    }),
    false
  );
});

test("el reinicio pendiente se interpreta por familia", () => {
  assert.equal(
    interpretarNecesitaReinicio("ubuntu", {
      existeFichero: true
    }),
    true
  );

  assert.equal(
    interpretarNecesitaReinicio("ubuntu", {
      existeFichero: false
    }),
    false
  );

  assert.equal(
    interpretarNecesitaReinicio("fedora", {
      code: 1,
      salida: "Core packages were updated"
    }),
    true
  );

  assert.equal(
    interpretarNecesitaReinicio("fedora", {
      code: 0,
      salida: "No core packages were updated so reboot is not required"
    }),
    false
  );
});
