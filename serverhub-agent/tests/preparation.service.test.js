const test = require("node:test");
const assert = require("node:assert/strict");

const {
  PASOS,
  RED_EDGE,
  CONTENEDOR_CADDY,
  RUTA_CADDY,
  IMAGEN_CADDY,
  RAM_MINIMA_BYTES,
  DISCO_MINIMO_BYTES,
  DISCO_RECOMENDADO_BYTES,
  esSistemaPreparable,
  evaluarPreflight,
  parsearMemoriaTotalBytes,
  parsearDiscoLibreBytes,
  parsearPuertosEscuchando,
  interpretarEstadoContenedor,
  accionContenedor,
  argumentosContenedorCaddy,
  inspeccionarServidor,
  ejecutarPasoPreparacion
} = require("../src/services/preparation.service");

function sistemaUbuntu() {
  return {
    platform: "linux",
    family: "ubuntu",
    distro: "Ubuntu",
    release: "24.04",
    codename: "noble",
    architecture: "x64",
    packageManager: "apt"
  };
}

function fallo(mensaje = "fallo", code = 1) {
  const error = new Error(mensaje);
  error.exitCode = code;
  error.stdout = "";
  error.stderr = mensaje;
  return error;
}

function crearExec(resolver) {
  const llamadas = [];

  async function exec(paso) {
    const clave = [paso.comando, ...paso.args].join(" ");
    llamadas.push(clave);

    const resultado = resolver(clave, paso);

    if (resultado instanceof Error) {
      throw resultado;
    }

    return {
      stdout: typeof resultado === "string"
        ? resultado
        : resultado?.stdout || ""
    };
  }

  exec.llamadas = llamadas;
  return exec;
}

function hechosBase(extra = {}) {
  const hechos = {
    sistema: sistemaUbuntu(),
    esLinux: true,
    root: true,
    memoriaTotalBytes: 2 * 1024 ** 3,
    discoLibreBytes: 20 * 1024 ** 3,
    puertos: [],
    puertoSsh: 22,
    docker: {
      instalado: true,
      servicioActivo: true,
      version: "Docker version 27.0.0",
      compose: "Docker Compose version v2.29.0"
    },
    caddy: {
      activo: true
    },
    firewall: {
      gestor: "ufw",
      instalado: true,
      activo: false,
      reglas: [],
      servicios: [],
      puertos: []
    },
    selinux: "disabled",
    reinicioPendiente: false,
    ...extra
  };

  hechos.preflight = evaluarPreflight(hechos);
  return hechos;
}

test("la receta tiene los pasos en el orden acordado", () => {
  assert.deepEqual(PASOS, [
    "inspect",
    "packages",
    "docker",
    "docker-service",
    "edge-network",
    "caddy",
    "firewall",
    "deploy-user"
  ]);
});

test("solo Linux con gestor conocido se puede preparar", () => {
  assert.equal(
    esSistemaPreparable(sistemaUbuntu()).ok,
    true
  );

  assert.equal(
    esSistemaPreparable({
      platform: "win32",
      family: "windows"
    }).ok,
    false
  );

  assert.equal(
    esSistemaPreparable({
      platform: "linux",
      family: "arch",
      distro: "Arch Linux"
    }).ok,
    false
  );
});

test("el preflight bloquea Windows sin ejecutar nada", async () => {
  const exec = crearExec(() => {
    throw new Error("no debe ejecutarse");
  });

  const resultado = await ejecutarPasoPreparacion(
    "inspect",
    {
      sistema: {
        platform: "win32",
        family: "windows"
      },
      ejecutar: exec
    }
  );

  assert.equal(resultado.status, "BLOCKED");
  assert.match(
    resultado.summary.motivo,
    /solo está disponible en Linux/
  );
  assert.deepEqual(exec.llamadas, []);
});

test("el preflight bloquea por RAM, disco, root y puertos", () => {
  const preflight = evaluarPreflight({
    sistema: sistemaUbuntu(),
    esLinux: true,
    root: false,
    memoriaTotalBytes: RAM_MINIMA_BYTES - 1,
    discoLibreBytes: DISCO_MINIMO_BYTES - 1,
    puertos: [
      { puerto: 80, proceso: "nginx" },
      { puerto: 443, proceso: "apache2" }
    ]
  });

  const codigos = preflight.bloqueos.map(
    (bloqueo) => bloqueo.code
  );

  assert.equal(preflight.ok, false);
  assert.ok(codigos.includes("sin_privilegios"));
  assert.ok(codigos.includes("ram_insuficiente"));
  assert.ok(codigos.includes("disco_insuficiente"));
  assert.ok(codigos.includes("puerto_80_ocupado"));
  assert.ok(codigos.includes("puerto_443_ocupado"));
});

test("el disco entre el mínimo y el recomendado avisa sin bloquear", () => {
  const preflight = evaluarPreflight({
    sistema: sistemaUbuntu(),
    esLinux: true,
    root: true,
    memoriaTotalBytes: 2 * 1024 ** 3,
    discoLibreBytes: DISCO_RECOMENDADO_BYTES - 1,
    puertos: [],
    reinicioPendiente: false,
    selinux: "disabled",
    docker: {
      instalado: false,
      servicioActivo: false
    }
  });

  assert.equal(preflight.ok, true);
  assert.ok(
    preflight.avisos.some(
      (aviso) => aviso.code === "disco_bajo"
    )
  );
});

test("Caddy ocupando 80 y 443 no bloquea", () => {
  const preflight = evaluarPreflight({
    sistema: sistemaUbuntu(),
    esLinux: true,
    root: true,
    memoriaTotalBytes: 2 * 1024 ** 3,
    discoLibreBytes: 20 * 1024 ** 3,
    puertos: [
      { puerto: 80, proceso: "docker-proxy" },
      { puerto: 443, proceso: "caddy" }
    ],
    reinicioPendiente: false,
    selinux: "disabled",
    docker: {
      instalado: true,
      servicioActivo: true
    }
  });

  assert.equal(preflight.ok, true);
});

test("una distribucion desconocida se bloquea", () => {
  const preflight = evaluarPreflight({
    sistema: {
      platform: "linux",
      family: "linux",
      distro: "Linux"
    },
    esLinux: true,
    root: true,
    memoriaTotalBytes: null,
    discoLibreBytes: null,
    puertos: []
  });

  assert.equal(preflight.ok, false);
  assert.equal(
    preflight.bloqueos[0].code,
    "distro_no_soportada"
  );
});

test("el preflight avisa de reinicio y SELinux sin bloquear", () => {
  const preflight = evaluarPreflight({
    sistema: sistemaUbuntu(),
    esLinux: true,
    root: true,
    memoriaTotalBytes: 2 * 1024 ** 3,
    discoLibreBytes: 20 * 1024 ** 3,
    puertos: [],
    reinicioPendiente: true,
    selinux: "enforcing",
    docker: {
      instalado: true,
      servicioActivo: false
    }
  });

  assert.equal(preflight.ok, true);
  assert.deepEqual(
    preflight.avisos.map((aviso) => aviso.code),
    [
      "reinicio_pendiente",
      "selinux_enforcing",
      "docker_inactivo"
    ]
  );
});

test("un paso mutante bloqueado no ejecuta comandos", async () => {
  const preflight = hechosBase({
    puertos: [
      { puerto: 80, proceso: "nginx" }
    ]
  });

  const exec = crearExec(() => {
    throw new Error("no debe ejecutarse");
  });

  const resultado = await ejecutarPasoPreparacion(
    "packages",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec
    }
  );

  assert.equal(resultado.status, "BLOCKED");
  assert.equal(
    resultado.summary.preflight.bloqueos[0].code,
    "puerto_80_ocupado"
  );
  assert.deepEqual(exec.llamadas, []);
});

test("memoria y disco se leen de sus formatos reales", () => {
  assert.equal(
    parsearMemoriaTotalBytes(
      "MemTotal:       2048000 kB\nMemFree: 1 kB\n"
    ),
    2048000 * 1024
  );

  assert.equal(
    parsearDiscoLibreBytes(
      "Filesystem 1024-blocks Used Available Capacity Mounted on\n" +
      "/dev/sda1 100000000 1000000 90000000 2% /\n"
    ),
    90000000 * 1024
  );

  assert.equal(parsearMemoriaTotalBytes(""), null);
  assert.equal(parsearDiscoLibreBytes(""), null);
});

test("ss se convierte en puerto y proceso", () => {
  const puertos = parsearPuertosEscuchando(`
LISTEN 0 4096 0.0.0.0:80 0.0.0.0:* users:(("caddy",pid=10,fd=3))
LISTEN 0 128 [::]:2222 [::]:* users:(("sshd",pid=11,fd=4))
LISTEN 0 4096 0.0.0.0:80 0.0.0.0:* users:(("caddy",pid=10,fd=4))
`);

  assert.deepEqual(puertos, [
    { puerto: 80, proceso: "caddy" },
    { puerto: 2222, proceso: "sshd" }
  ]);
});

test("el estado del contenedor decide omitir, iniciar o crear", () => {
  assert.equal(
    interpretarEstadoContenedor({
      ok: true,
      stdout: "true\n"
    }),
    "running"
  );

  assert.equal(
    interpretarEstadoContenedor({
      ok: true,
      stdout: "false\n"
    }),
    "stopped"
  );

  assert.equal(
    interpretarEstadoContenedor({
      ok: false,
      stdout: ""
    }),
    "missing"
  );

  assert.equal(accionContenedor("running"), "omitir");
  assert.equal(accionContenedor("stopped"), "iniciar");
  assert.equal(accionContenedor("missing"), "crear");
});

test("Caddy publica 80 y 443 y etiqueta volumenes con SELinux", () => {
  const sinSelinux = argumentosContenedorCaddy({
    estadoSelinux: "disabled"
  }).join(" ");

  const conSelinux = argumentosContenedorCaddy({
    estadoSelinux: "enforcing"
  }).join(" ");

  assert.match(sinSelinux, /-p 80:80/);
  assert.match(sinSelinux, /-p 443:443/);
  assert.match(sinSelinux, /--name serverhub-caddy/);
  assert.match(sinSelinux, /--network serverhub-edge/);
  assert.match(sinSelinux, /caddy:2-alpine/);
  assert.ok(!sinSelinux.includes(":Z"));

  assert.match(conSelinux, /Caddyfile:Z/);
  assert.match(conSelinux, /data:Z/);
  assert.match(conSelinux, /config:Z/);
});

test("edge-network crea la red solo si falta", async () => {
  const preflight = hechosBase();

  const execExiste = crearExec((clave) => {
    if (clave === "docker network inspect serverhub-edge") {
      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const existente = await ejecutarPasoPreparacion(
    "edge-network",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: execExiste
    }
  );

  assert.equal(existente.summary.omitido, true);
  assert.deepEqual(execExiste.llamadas, [
    "docker network inspect serverhub-edge"
  ]);

  const execFalta = crearExec((clave) => {
    if (clave === "docker network inspect serverhub-edge") {
      return fallo("no such network");
    }

    if (clave === "docker network create serverhub-edge") {
      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const creada = await ejecutarPasoPreparacion(
    "edge-network",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: execFalta
    }
  );

  assert.equal(creada.summary.red, RED_EDGE);
  assert.equal(creada.summary.omitido, false);
});

test("docker se omite si el cliente y Compose funcionan", async () => {
  const preflight = hechosBase();

  const exec = crearExec((clave) => {
    if (clave === "docker --version") {
      return "Docker version 27.0.0, build abc";
    }

    if (clave === "docker compose version") {
      return "Docker Compose version v2.29.0";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "docker",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec
    }
  );

  assert.equal(resultado.summary.omitido, true);
  assert.equal(exec.llamadas.length, 2);
});

test("docker se instala con el repositorio oficial", async () => {
  const preflight = hechosBase();
  const escritos = [];
  let instalado = false;

  const exec = crearExec((clave) => {
    const normalizada = clave.replace(
      " -o APT::Sandbox::User=root",
      ""
    );

    if (normalizada === "docker --version") {
      return fallo("docker: not found", 127);
    }

    if (normalizada === "docker compose version") {
      return instalado
        ? "Docker Compose version v2.29.0"
        : fallo("docker: not found", 127);
    }

    if (
      normalizada === "install -m 0755 -d /etc/apt/keyrings" ||
      normalizada.startsWith("curl -fsSL ") ||
      normalizada === "chmod a+r /etc/apt/keyrings/docker.asc" ||
      normalizada === "apt-get update" ||
      normalizada.startsWith("apt-get install -y")
    ) {
      if (normalizada.startsWith("apt-get install -y")) {
        instalado = true;
      }

      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "docker",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec,
      dependencias: {
        escribirArchivo: async (ruta, contenido) => {
          escritos.push({ ruta, contenido });
        }
      }
    }
  );

  assert.equal(resultado.summary.instalado, true);
  assert.equal(escritos.length, 1);
  assert.equal(
    escritos[0].ruta,
    "/etc/apt/sources.list.d/docker.list"
  );
  assert.match(
    escritos[0].contenido,
    /download\.docker\.com\/linux\/ubuntu noble stable/
  );
});

test("Caddy existente y sano no se recrea", async () => {
  const preflight = hechosBase();

  const exec = crearExec((clave) => {
    if (clave.startsWith("docker inspect")) {
      return "true";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "caddy",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec,
      dependencias: {
        existeRuta: async () => true,
        crearDirectorio: async () => {},
        escribirArchivo: async () => {
          throw new Error("no debe escribir");
        }
      }
    }
  );

  assert.equal(resultado.summary.accion, "omitir");
  assert.equal(
    exec.llamadas.some(
      (clave) => clave.startsWith("docker run")
    ),
    false
  );
});

test("Caddy se crea con sus volumenes y su Caddyfile", async () => {
  const preflight = hechosBase();
  const escritos = [];

  const exec = crearExec((clave) => {
    if (clave.startsWith("docker inspect")) {
      return fallo("no such container");
    }

    if (clave.startsWith("docker run")) {
      return "id";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "caddy",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec,
      dependencias: {
        existeRuta: async () => false,
        crearDirectorio: async () => {},
        escribirArchivo: async (ruta, contenido) => {
          escritos.push({ ruta, contenido });
        }
      }
    }
  );

  assert.equal(resultado.summary.accion, "crear");
  assert.equal(escritos.length, 1);
  assert.equal(
    escritos[0].ruta,
    `${RUTA_CADDY}/Caddyfile`
  );

  const ejecucion = exec.llamadas.find(
    (clave) => clave.startsWith("docker run")
  );

  assert.match(ejecucion, new RegExp(CONTENEDOR_CADDY));
  assert.match(ejecucion, new RegExp(IMAGEN_CADDY.replace(/[.]/g, "\\.")));
});

test("el firewall permite SSH antes de habilitarse y termina activo", async () => {
  const preflight = hechosBase({
    firewall: {
      gestor: "ufw",
      instalado: true,
      activo: false,
      reglas: [],
      servicios: [],
      puertos: []
    }
  });

  const exec = crearExec((clave) => {
    if (clave === "ufw --version") {
      return "ufw 0.36.2";
    }

    if (clave === "firewall-cmd --version") {
      return fallo("firewall-cmd: not found", 127);
    }

    if (clave === "ufw status") {
      return (
        "Status: active\n\n" +
        "22/tcp ALLOW Anywhere\n" +
        "80/tcp ALLOW Anywhere\n" +
        "443/tcp ALLOW Anywhere\n"
      );
    }

    if (clave.startsWith("ufw ")) {
      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "firewall",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec
    }
  );

  assert.equal(resultado.status, "COMPLETED");
  assert.equal(resultado.summary.gestor, "ufw");

  const permitirSsh = exec.llamadas.indexOf("ufw allow 22/tcp");
  const habilitar = exec.llamadas.indexOf("ufw --force enable");

  assert.ok(permitirSsh > -1);
  assert.ok(habilitar > -1);
  assert.ok(permitirSsh < habilitar);
});

test("deploy-user no recrea el usuario pero asegura el grupo docker", async () => {
  const preflight = hechosBase();

  const exec = crearExec((clave) => {
    if (clave === "id -u deploy") {
      return "1000";
    }

    if (clave === "usermod -aG docker deploy") {
      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "deploy-user",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec
    }
  );

  assert.equal(resultado.summary.creado, false);
  assert.equal(
    exec.llamadas.includes("useradd --create-home --shell /bin/bash deploy"),
    false
  );
  assert.ok(
    exec.llamadas.includes("usermod -aG docker deploy")
  );
});

test("deploy-user crea el usuario si no existe", async () => {
  const preflight = hechosBase();

  const exec = crearExec((clave) => {
    if (clave === "id -u deploy") {
      return fallo("no such user", 1);
    }

    if (
      clave === "useradd --create-home --shell /bin/bash deploy" ||
      clave === "usermod -aG docker deploy"
    ) {
      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "deploy-user",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec
    }
  );

  assert.equal(resultado.summary.creado, true);
  assert.ok(
    exec.llamadas.includes(
      "useradd --create-home --shell /bin/bash deploy"
    )
  );
});

test("docker-service habilita, arranca y comprueba el demonio", async () => {
  const preflight = hechosBase();

  const exec = crearExec((clave) => {
    if (
      clave === "systemctl enable docker" ||
      clave === "systemctl start docker" ||
      clave === "docker info"
    ) {
      return "";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "docker-service",
    {
      sistema: sistemaUbuntu(),
      preflight,
      ejecutar: exec
    }
  );

  assert.equal(resultado.summary.activo, true);
  assert.deepEqual(exec.llamadas, [
    "systemctl enable docker",
    "systemctl start docker",
    "docker info"
  ]);
});

test("docker-service activa SELinux en daemon.json y reinicia Docker", async () => {
  const hechos = hechosBase({ selinux: "enforcing" });
  const escritos = [];

  const exec = crearExec((clave) => {
    if (
      clave === "systemctl enable docker" ||
      clave === "systemctl restart docker" ||
      clave === "docker info"
    ) {
      return "";
    }

    if (clave === "docker info --format {{json .SecurityOptions}}") {
      return '["name=seccomp","name=selinux"]';
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "docker-service",
    {
      sistema: sistemaUbuntu(),
      preflight: hechos,
      ejecutar: exec,
      dependencias: {
        existeRuta: async () => false,
        leerArchivo: async () => {
          throw new Error("no debe leerse");
        },
        escribirArchivo: async (ruta, contenido, modo) => {
          escritos.push({ ruta, contenido, modo });
        }
      }
    }
  );

  assert.equal(resultado.summary.activo, true);
  assert.equal(resultado.summary.selinux, true);
  assert.equal(escritos.length, 1);
  assert.equal(escritos[0].ruta, "/etc/docker/daemon.json");
  assert.equal(escritos[0].modo, 0o644);
  assert.deepEqual(JSON.parse(escritos[0].contenido), {
    "selinux-enabled": true
  });
  assert.deepEqual(exec.llamadas, [
    "systemctl enable docker",
    "systemctl restart docker",
    "docker info",
    "docker info --format {{json .SecurityOptions}}"
  ]);
});

test("docker-service fusiona daemon.json y no reinicia si SELinux ya está", async () => {
  const hechos = hechosBase({ selinux: "enforcing" });
  const escritos = [];

  const exec = crearExec((clave) => {
    if (
      clave === "systemctl enable docker" ||
      clave === "systemctl start docker" ||
      clave === "docker info"
    ) {
      return "";
    }

    if (clave === "docker info --format {{json .SecurityOptions}}") {
      return '["name=selinux"]';
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const resultado = await ejecutarPasoPreparacion(
    "docker-service",
    {
      sistema: sistemaUbuntu(),
      preflight: hechos,
      ejecutar: exec,
      dependencias: {
        existeRuta: async () => true,
        leerArchivo: async () =>
          '{\n  "log-driver": "journald",\n  "selinux-enabled": true\n}\n',
        escribirArchivo: async (ruta, contenido) => {
          escritos.push({ ruta, contenido });
        }
      }
    }
  );

  assert.equal(resultado.summary.selinux, true);
  assert.equal(escritos.length, 0);
  assert.deepEqual(exec.llamadas, [
    "systemctl enable docker",
    "systemctl start docker",
    "docker info",
    "docker info --format {{json .SecurityOptions}}"
  ]);
});

test("docker-service fusiona claves existentes sin perderlas", async () => {
  const hechos = hechosBase({ selinux: "enforcing" });
  const escritos = [];

  const exec = crearExec((clave) => {
    if (
      clave === "systemctl enable docker" ||
      clave === "systemctl restart docker" ||
      clave === "docker info"
    ) {
      return "";
    }

    if (clave === "docker info --format {{json .SecurityOptions}}") {
      return '["name=selinux"]';
    }

    throw new Error(`inesperado: ${clave}`);
  });

  await ejecutarPasoPreparacion(
    "docker-service",
    {
      sistema: sistemaUbuntu(),
      preflight: hechos,
      ejecutar: exec,
      dependencias: {
        existeRuta: async () => true,
        leerArchivo: async () => '{"log-driver":"journald"}',
        escribirArchivo: async (ruta, contenido) => {
          escritos.push({ ruta, contenido });
        }
      }
    }
  );

  assert.equal(escritos.length, 1);
  assert.deepEqual(JSON.parse(escritos[0].contenido), {
    "log-driver": "journald",
    "selinux-enabled": true
  });
});

test("docker-service rechaza daemon.json inválido sin ejecutar nada", async () => {
  const hechos = hechosBase({ selinux: "enforcing" });
  const exec = crearExec(() => {
    throw new Error("no debe ejecutarse");
  });

  await assert.rejects(
    () =>
      ejecutarPasoPreparacion(
        "docker-service",
        {
          sistema: sistemaUbuntu(),
          preflight: hechos,
          ejecutar: exec,
          dependencias: {
            existeRuta: async () => true,
            leerArchivo: async () => "{ roto",
            escribirArchivo: async () => {}
          }
        }
      ),
    (error) => error.code === "docker_config_invalido"
  );

  assert.equal(exec.llamadas.length, 0);
});

test("docker-service falla si Enforcing no se refleja en Docker", async () => {
  const hechos = hechosBase({ selinux: "enforcing" });
  const exec = crearExec((clave) => {
    if (
      clave === "systemctl enable docker" ||
      clave === "systemctl restart docker" ||
      clave === "docker info"
    ) {
      return "";
    }

    if (clave === "docker info --format {{json .SecurityOptions}}") {
      return '["name=seccomp,profile=builtin"]';
    }

    throw new Error(`inesperado: ${clave}`);
  });

  await assert.rejects(
    () =>
      ejecutarPasoPreparacion(
        "docker-service",
        {
          sistema: sistemaUbuntu(),
          preflight: hechos,
          ejecutar: exec,
          dependencias: {
            existeRuta: async () => false,
            escribirArchivo: async () => {}
          }
        }
      ),
    (error) => error.code === "docker_sin_selinux"
  );
});

test("un paso desconocido no se ejecuta", async () => {
  await assert.rejects(
    () =>
      ejecutarPasoPreparacion(
        "borrar-todo",
        {
          sistema: sistemaUbuntu()
        }
      ),
    (error) =>
      error.code === "paso_no_valido"
  );
});

test("la inspeccion real reune distro, disco, puertos y SSH", async () => {
  const exec = crearExec((clave) => {
    if (clave === "id -u") {
      return "0";
    }

    if (clave === "df -Pk /") {
      return (
        "Filesystem 1024-blocks Used Available Capacity Mounted on\n" +
        "/dev/sda1 100000000 1000000 90000000 2% /\n"
      );
    }

    if (clave === "ss -ltnpH") {
      return (
        'LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))\n'
      );
    }

    if (clave === "sshd -T") {
      return "port 2222\n";
    }

    if (clave === "getenforce") {
      return "Disabled";
    }

    if (clave === "docker --version") {
      return fallo("docker: not found", 127);
    }

    if (clave === "docker compose version") {
      return fallo("docker: not found", 127);
    }

    if (clave === "ufw --version") {
      return "ufw 0.36.2";
    }

    if (clave === "firewall-cmd --version") {
      return fallo("not found", 127);
    }

    if (clave === "ufw status") {
      return "Status: inactive\n";
    }

    throw new Error(`inesperado: ${clave}`);
  });

  const hechos = await inspeccionarServidor({
    sistema: sistemaUbuntu(),
    ejecutar: exec,
    dependencias: {
      leerArchivo: async (ruta) => {
        if (ruta === "/proc/meminfo") {
          return "MemTotal: 2097152 kB\n";
        }

        return "";
      },
      existeRuta: async () => false
    }
  });

  assert.equal(hechos.root, true);
  assert.equal(hechos.puertoSsh, 2222);
  assert.equal(hechos.memoriaTotalBytes, 2 * 1024 ** 3);
  assert.equal(
    hechos.puertos[0].proceso,
    "sshd"
  );
  assert.equal(hechos.firewall.gestor, "ufw");
  assert.equal(hechos.firewall.activo, false);
  assert.equal(hechos.preflight.ok, true);
});
