const test = require("node:test");
const assert = require("node:assert/strict");

const {
  parsearPuertoSsh,
  parsearEstadoUfw,
  parsearEstadoFirewalld,
  elegirGestorFirewall,
  crearPlanFirewall
} = require("../src/adapters/firewall");

test("sshd -T manda sobre el fichero de configuracion", () => {
  const puerto = parsearPuertoSsh({
    salidaSshdT: "port 2222\nport 22\n",
    contenidoConfig: "Port 2200\n"
  });

  assert.equal(puerto, 2222);
});

test("el fichero sirve de respaldo e ignora comentarios", () => {
  const puerto = parsearPuertoSsh({
    salidaSshdT: "",
    contenidoConfig: "# Port 2222\nPort 2200\n"
  });

  assert.equal(puerto, 2200);
});

test("un puerto invalido cae al valor por defecto", () => {
  assert.equal(
    parsearPuertoSsh({
      salidaSshdT: "port 99999\n",
      contenidoConfig: "Port 0\n"
    }),
    22
  );

  assert.equal(
    parsearPuertoSsh({
      salidaSshdT: "",
      contenidoConfig: "",
      porDefecto: 2222
    }),
    2222
  );
});

test("ufw se lee activo y con sus reglas", () => {
  const estado = parsearEstadoUfw(`
Status: active
Logging: on (low)
Default: deny (incoming), allow (outgoing), disabled (routed)
New profiles: skip

To                         Action      From

22/tcp                     ALLOW IN    Anywhere
80,443/tcp                 ALLOW IN    Anywhere
`);

  assert.equal(estado.activo, true);
  assert.deepEqual(estado.reglas.sort(), ["22/tcp", "80,443/tcp"]);
});

test("firewalld separa servicios y puertos", () => {
  const estado = parsearEstadoFirewalld(`
public (active)
  target: default
  services: ssh dhcpv6-client
  ports: 2222/tcp 8080/tcp
`);

  assert.equal(estado.activo, true);
  assert.deepEqual(estado.servicios, ["ssh", "dhcpv6-client"]);
  assert.deepEqual(estado.puertos, ["2222/tcp", "8080/tcp"]);
});

test("el gestor se elige por familia y por binario presente", () => {
  assert.equal(
    elegirGestorFirewall({
      family: "fedora",
      tieneFirewalld: true,
      tieneUfw: false
    }),
    "firewalld"
  );

  assert.equal(
    elegirGestorFirewall({
      family: "ubuntu",
      tieneFirewalld: false,
      tieneUfw: true
    }),
    "ufw"
  );

  assert.equal(
    elegirGestorFirewall({
      family: "fedora"
    }),
    "firewalld"
  );

  assert.equal(
    elegirGestorFirewall({
      family: "ubuntu"
    }),
    "ufw"
  );
});

test("ufw permite SSH y web antes de habilitarse", () => {
  const plan = crearPlanFirewall({
    gestor: "ufw",
    puertoSsh: 2222,
    estado: {
      instalado: true,
      activo: false,
      reglas: []
    }
  });

  const allowSsh = plan.pasos.findIndex(
    (paso) => paso.id === "ufw-allow-2222"
  );
  const allow80 = plan.pasos.findIndex(
    (paso) => paso.id === "ufw-allow-80"
  );
  const allow443 = plan.pasos.findIndex(
    (paso) => paso.id === "ufw-allow-443"
  );
  const enable = plan.pasos.findIndex(
    (paso) => paso.args.includes("enable")
  );

  assert.ok(allowSsh > -1);
  assert.ok(allow80 > -1);
  assert.ok(allow443 > -1);
  assert.ok(allowSsh < enable);
  assert.ok(allow80 < enable);
  assert.ok(allow443 < enable);
});

test("ufw no repite reglas ni se rehabilita", () => {
  const plan = crearPlanFirewall({
    gestor: "ufw",
    puertoSsh: 22,
    estado: {
      instalado: true,
      activo: true,
      reglas: ["22/tcp", "80/tcp", "443/tcp"]
    }
  });

  assert.equal(
    plan.pasos.some((paso) => paso.id?.startsWith("ufw-allow")),
    false
  );
  assert.equal(
    plan.pasos.some((paso) => paso.args.includes("enable")),
    false
  );
});

test("ufw se instala si no esta presente", () => {
  const plan = crearPlanFirewall({
    gestor: "ufw",
    puertoSsh: 22,
    estado: {
      instalado: false,
      activo: false,
      reglas: []
    }
  });

  assert.equal(plan.pasos[0].comando, "apt-get");
  assert.ok(plan.pasos[0].args.includes("ufw"));
});

test("firewalld usa puerto real para SSH y servicios web", () => {
  const plan = crearPlanFirewall({
    gestor: "firewalld",
    puertoSsh: 2222,
    estado: {
      instalado: true,
      activo: true,
      servicios: [],
      puertos: []
    }
  });

  const args = plan.pasos.map((paso) => paso.args.join(" "));

  assert.ok(args.includes("--permanent --add-port=2222/tcp"));
  assert.ok(args.includes("--permanent --add-service=http"));
  assert.ok(args.includes("--permanent --add-service=https"));
  assert.ok(args.includes("--reload"));
});

test("firewalld no añade lo que ya existe", () => {
  const plan = crearPlanFirewall({
    gestor: "firewalld",
    puertoSsh: 22,
    estado: {
      instalado: true,
      activo: true,
      servicios: ["ssh", "http", "https"],
      puertos: []
    }
  });

  assert.equal(
    plan.pasos.some((paso) => paso.args.includes("--reload")),
    false
  );
});

test("firewalld detenido se arranca antes de tocar reglas", () => {
  const plan = crearPlanFirewall({
    gestor: "firewalld",
    puertoSsh: 22,
    estado: {
      instalado: true,
      activo: false,
      servicios: [],
      puertos: []
    }
  });

  const arranque = plan.pasos.findIndex(
    (paso) =>
      paso.comando === "systemctl" &&
      paso.args.includes("firewalld")
  );

  assert.ok(arranque > -1);
  assert.equal(
    plan.pasos[0].comando,
    "systemctl"
  );
});

test("un puerto SSH invalido no genera plan", () => {
  const plan = crearPlanFirewall({
    gestor: "ufw",
    puertoSsh: 70000,
    estado: {}
  });

  assert.equal(plan.soportado, false);
});
