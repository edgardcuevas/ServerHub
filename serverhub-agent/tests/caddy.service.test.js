const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const fs =
    require("fs");
const os =
    require("os");
const path =
    require("path");
const caddy =
    require(
        "../src/services/caddy.service"
    );

test(
    "normaliza y valida dominios",
    () => {
        assert.equal(
            caddy.normalizeDomain("App.Ejemplo.com."),
            "app.ejemplo.com"
        );
        assert.equal(
            caddy.normalizeDomain("localhost"),
            null
        );
        assert.equal(
            caddy.normalizeDomain("127.0.0.1"),
            null
        );
        assert.equal(
            caddy.normalizeDomain("*.ejemplo.com"),
            null
        );
    }
);

test(
    "genera un Caddyfile con varias rutas",
    () => {
        const content =
            caddy.buildCaddyfile(
                {
                    "1": {
                        domain: "app1.test.example",
                        targetIp: "172.18.0.2",
                        internalPort: 3000
                    },
                    "2": {
                        domain: "app2.test.example",
                        targetIp: "172.18.0.3",
                        internalPort: 8080
                    }
                },
                {
                    email: "ops@example.com"
                }
            );

        assert.match(
            content,
            /https:\/\/app1\.test\.example/
        );
        assert.match(
            content,
            /reverse_proxy 172\.18\.0\.2:3000/
        );
        assert.match(
            content,
            /email ops@example\.com/
        );
    }
);

test(
    "aplica una ruta, recarga Caddy y guarda el estado",
    async () => {
        const directory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-caddy-"
                )
            );
        const reloads = [];
        const ips = {
            "app-next": "172.18.0.9"
        };
        const result =
            await caddy.applyRoute(
                {
                    applicationId: 7,
                    domain: "app.ejemplo.com",
                    containerName: "app-next",
                    internalPort: 3000
                },
                {
                    caddyDirectory: directory,
                    getContainerIp: name => ips[name],
                    runCommand: async command => {
                        if (
                            command.args &&
                            command.args[0] === "exec"
                        ) {
                            reloads.push(command.args);
                        }
                        return { stdout: "" };
                    },
                    probeTls: async () => ({
                        ok: true,
                        error: null
                    })
                }
            );

        assert.equal(
            result.status,
            "ACTIVE"
        );
        assert.equal(
            result.tlsStatus,
            "READY"
        );
        assert.equal(
            reloads.length,
            1
        );
        assert.equal(
            fs.existsSync(
                path.join(
                    directory,
                    "routes.json"
                )
            ),
            true
        );
        assert.match(
            fs.readFileSync(
                path.join(
                    directory,
                    "Caddyfile"
                ),
                "utf8"
            ),
            /reverse_proxy 172\.18\.0\.9:3000/
        );
    }
);

test(
    "restaura el Caddyfile si la recarga falla",
    async () => {
        const directory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-caddy-"
                )
            );
        fs.writeFileSync(
            path.join(directory, "Caddyfile"),
            "OLD CONTENT\n",
            "utf8"
        );
        let reloadCount = 0;

        await assert.rejects(
            caddy.applyRoute(
                {
                    applicationId: 9,
                    domain: "app.ejemplo.com",
                    containerName: "app-next",
                    internalPort: 3000
                },
                {
                    caddyDirectory: directory,
                    getContainerIp: () => "172.18.0.9",
                    runCommand: async command => {
                        if (
                            command.args &&
                            command.args[0] === "exec"
                        ) {
                            reloadCount += 1;
                            if (reloadCount === 1) {
                                throw new Error("reload failed");
                            }
                        }
                        return { stdout: "" };
                    },
                    probeTls: async () => ({
                        ok: true,
                        error: null
                    })
                }
            ),
            /No se pudo recargar Caddy/
        );

        assert.equal(
            fs.readFileSync(
                path.join(directory, "Caddyfile"),
                "utf8"
            ),
            "OLD CONTENT\n"
        );
    }
);
