/**
 * Contrato de los endpoints publicos del instalador.
 *
 * Se apunta AGENT_RELEASES_DIR a un directorio temporal para no
 * depender de que la maquina tenga paquetes publicados.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const request =
    require("supertest");

const {
    verifyTestConnection,
    closeTestPool
} = require(
    "../helpers/database.helper"
);

const DIRECTORIO =
    fs.mkdtempSync(
        path.join(
            os.tmpdir(),
            "serverhub-installer-test-"
        )
    );

const INSTALADOR =
    "#!/usr/bin/env bash\necho instalador de prueba\n";

const MANIFIESTO = {
    versions: {
        "9.9.9": {
            version: "9.9.9",
            file: "serverhub-agent-9.9.9.tar.gz",
            sha256: "a".repeat(64),
            signature: "ZmlybWE=",
            publishedAt:
                "2026-01-01T00:00:00.000Z"
        }
    },
    latest: "9.9.9"
};

fs.writeFileSync(
    path.join(DIRECTORIO, "install.sh"),
    INSTALADOR
);

fs.writeFileSync(
    path.join(DIRECTORIO, "manifest.json"),
    JSON.stringify(MANIFIESTO)
);

process.env.AGENT_RELEASES_DIR =
    DIRECTORIO;

process.env.AGENT_INSTALLER_PATH =
    path.join(DIRECTORIO, "install.sh");

const app =
    require("../../src/app");

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

});

after(async () => {

    await closeTestPool();

    fs.rmSync(
        DIRECTORIO,
        {
            recursive: true,
            force: true
        }
    );

});

test(
    "GET /api/agent/bootstrap devuelve la ultima version",
    async () => {

        const respuesta =
            await request(app)
                .get("/api/agent/bootstrap");

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        assert.equal(
            respuesta.body.release.version,
            "9.9.9"
        );

        assert.equal(
            respuesta.body.release.sha256,
            "a".repeat(64)
        );

        assert.equal(
            respuesta.body.release.url,
            "/api/agent/releases/serverhub-agent-9.9.9.tar.gz"
        );

    }
);

test(
    "GET /api/agent/install.sh sirve el script como shell",
    async () => {

        const respuesta =
            await request(app)
                .get("/api/agent/install.sh");

        assert.equal(
            respuesta.status,
            200
        );

        assert.match(
            respuesta.headers["content-type"],
            /text\/x-shellscript/
        );

        assert.equal(
            respuesta.text,
            INSTALADOR
        );

    }
);

test(
    "sin instalador publicado responde 503 en JSON",
    async () => {

        fs.rmSync(
            path.join(
                DIRECTORIO,
                "install.sh"
            )
        );

        const respuesta =
            await request(app)
                .get("/api/agent/install.sh");

        assert.equal(
            respuesta.status,
            503
        );

        assert.equal(
            respuesta.body.success,
            false
        );

    }
);

test(
    "sin manifiesto responde 503 en bootstrap",
    async () => {

        fs.rmSync(
            path.join(
                DIRECTORIO,
                "manifest.json"
            )
        );

        const respuesta =
            await request(app)
                .get("/api/agent/bootstrap");

        assert.equal(
            respuesta.status,
            503
        );

        assert.equal(
            respuesta.body.success,
            false
        );

    }
);
