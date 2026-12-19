/**
 * Artefactos de instalacion en Linux: unidad systemd e instalador.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("node:fs");

const os =
    require("node:os");

const path =
    require("node:path");

const {
    spawnSync
} = require("node:child_process");

const RAIZ =
    path.resolve(
        __dirname,
        ".."
    );

const RUTA_UNIDAD =
    path.join(
        RAIZ,
        "systemd",
        "serverhub-agent.service"
    );

const RUTA_INSTALADOR =
    path.join(
        RAIZ,
        "scripts",
        "install.sh"
    );

const RUTA_BOOTSTRAP =
    path.join(
        RAIZ,
        "scripts",
        "bootstrap.sh"
    );

function leer(ruta) {

    return fs.readFileSync(
        ruta,
        "utf8"
    );

}

const BASH_DISPONIBLE =
    (() => {

        const candidatos = [
            "bash"
        ];

        if (process.platform === "win32") {

            candidatos.push(
                "C:\\Program Files\\Git\\bin\\bash.exe",
                "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
                "C:\\Program Files (x86)\\Git\\bin\\bash.exe"
            );

        }

        for (
            const candidato of candidatos
        ) {

            const resultado =
                spawnSync(
                    candidato,
                    ["--version"],
                    { encoding: "utf8" }
                );

            if (resultado.status === 0) {

                return candidato;

            }

        }

        return null;

    })();

test(
    "la unidad systemd arranca el agente con reinicio",
    () => {

        const unidad = leer(RUTA_UNIDAD);

        assert.match(
            unidad,
            /ExecStart=@NODE_BIN@ --max-old-space-size=192 @INSTALL_DIR@\/src\/index\.js/
        );

        assert.match(
            unidad,
            /Restart=on-failure/
        );

        assert.match(
            unidad,
            /WantedBy=multi-user\.target/
        );

        assert.match(
            unidad,
            /SERVERHUB_CREDENTIALS_PATH=@STATE_DIR@\/credentials\.json/
        );

    }
);

test(
    "la unidad no bloquea el acceso al sistema",
    () => {

        const unidad = leer(RUTA_UNIDAD);

        assert.match(
            unidad,
            /User=@SERVICE_USER@/
        );

        assert.match(
            unidad,
            /Group=@SERVICE_GROUP@/
        );

        assert.equal(
            unidad.includes("ProtectSystem=strict"),
            false,
            "el agente debe poder escribir archivos en todo el sistema"
        );

        assert.equal(
            unidad.includes("ProtectHome=true"),
            false,
            "el agente debe poder administrar los directorios home"
        );

        assert.match(
            leer(RUTA_INSTALADOR),
            /SERVICE_USER="root"/
        );

        assert.match(
            leer(RUTA_INSTALADOR),
            /SERVICE_GROUP=/
        );

    }
);

test(
    "la unidad aplica endurecimiento sin recortar funciones",
    () => {

        const unidad = leer(RUTA_UNIDAD);

        for (const directiva of [
            "ProtectKernelTunables=yes",
            "ProtectKernelModules=yes",
            "ProtectControlGroups=yes",
            "ProtectClock=yes",
            "ProtectHostname=yes",
            "RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK",
            "UMask=0022"
        ]) {

            assert.ok(
                unidad.includes(directiva),
                `falta ${directiva}`
            );

        }

        for (const prohibida of [
            // Con SELinux en Enforcing, NoNewPrivileges impide la
            // transición a rpm_script_t y los scriptlets de los RPM
            // fallan con código 127 (visto en Fedora 45).
            "NoNewPrivileges=yes",
            "ProtectSystem=strict",
            "ProtectHome=yes",
            "PrivateTmp=yes"
        ]) {

            assert.equal(
                unidad.includes(prohibida),
                false,
                `${prohibida} rompe la administración del sistema`
            );

        }

        assert.match(
            unidad,
            /User=@SERVICE_USER@/
        );

    }
);

test(
    "el instalador instala Node si falta y protege las credenciales",
    () => {

        const instalador =
            leer(RUTA_INSTALADOR);

        assert.match(
            instalador,
            /NODE_MIN_MAJOR=18/
        );

        assert.match(
            instalador,
            /instalar_node/
        );

        assert.match(
            instalador,
            /--no-node-install/
        );

        assert.match(
            instalador,
            /chmod 0600/
        );

        assert.match(
            instalador,
            /systemctl enable/
        );

        assert.match(
            instalador,
            /--registration-key/
        );

        assert.match(
            instalador,
            /SERVERHUB_CREDENTIALS_PATH/
        );

        assert.match(
            instalador,
            /--api-fallback-url/
        );

        assert.match(
            instalador,
            /apiFallbackUrls/
        );

    }
);

test(
    "el instalador para el servicio antes de copiar y lo reinicia",
    () => {

        const instalador =
            leer(RUTA_INSTALADOR);

        assert.match(
            instalador,
            /ESTABA_ACTIVO=0/
        );

        assert.match(
            instalador,
            /systemctl is-active "\$SERVICE_NAME"/
        );

        assert.match(
            instalador,
            /ESTADO_SERVICIO=/
        );

        assert.match(
            instalador,
            /== "activating"/
        );

        assert.match(
            instalador,
            /systemctl stop "\$SERVICE_NAME"/
        );

        assert.match(
            instalador,
            /systemctl restart "\$SERVICE_NAME"/
        );

    }
);

test(
    "el instalador no depende de rutas de Windows",
    () => {

        const instalador =
            leer(RUTA_INSTALADOR);

        assert.equal(
            instalador.includes("\r\n"),
            false,
            "un script bash con CRLF falla al ejecutarse"
        );

        assert.ok(
            instalador.startsWith(
                "#!/usr/bin/env bash\n"
            )
        );

    }
);

test(
    "git conserva LF en los scripts bash",
    () => {

        const atributos =
            leer(
                path.join(
                    RAIZ,
                    "..",
                    ".gitattributes"
                )
            );

        assert.match(
            atributos,
            /^\*\.sh text eol=lf$/m
        );

    }
);

test(
    "el instalador de un solo comando verifica el paquete antes de usarlo",
    () => {

        const script =
            leer(RUTA_BOOTSTRAP);

        assert.match(
            script,
            /api\/agent\/bootstrap/
        );

        assert.match(
            script,
            /api\/agent\/releases\//
        );

        assert.match(
            script,
            /sha256sum/
        );

        assert.match(
            script,
            /--no-same-owner/
        );

        /**
         * El nombre del paquete se valida con un patron antes
         * de construir la URL de descarga.
         */
        assert.match(
            script,
            /\^serverhub-agent-\[0-9\]\+/
        );

        assert.match(
            script,
            /--no-node-install/
        );

        assert.match(
            script,
            /--api-fallback-url/
        );

    }
);

test(
    "el instalador de un solo comando usa LF y bash",
    () => {

        const script =
            leer(RUTA_BOOTSTRAP);

        assert.equal(
            script.includes("\r\n"),
            false,
            "un script bash con CRLF falla al ejecutarse"
        );

        assert.ok(
            script.startsWith(
                "#!/usr/bin/env bash\n"
            )
        );

    }
);

test(
    "el instalador de un solo comando tiene sintaxis bash valida",
    {
        skip:
            !BASH_DISPONIBLE
    },
    () => {

        const resultado =
            spawnSync(
                BASH_DISPONIBLE,
                ["-n"],
                {
                    input: leer(RUTA_BOOTSTRAP),
                    encoding: "utf8",
                    cwd: os.tmpdir()
                }
            );

        assert.equal(
            resultado.status,
            0,
            resultado.stderr
        );

    }
);

test(
    "el instalador tiene sintaxis bash valida",
    {
        skip:
            !BASH_DISPONIBLE
    },
    () => {

        const resultado =
            spawnSync(
                BASH_DISPONIBLE,
                ["-n"],
                {
                    input: leer(RUTA_INSTALADOR),
                    encoding: "utf8",
                    cwd: os.tmpdir()
                }
            );

        assert.equal(
            resultado.status,
            0,
            resultado.stderr
        );

    }
);
