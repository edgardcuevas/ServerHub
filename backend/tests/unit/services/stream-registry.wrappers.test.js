/**
 * Los dos registries conservan su contrato y comparten la
 * implementacion generica. Aqui se usa un TTL corto para ver la
 * liberacion real de una conexion abandonada.
 */

const {
    test,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

process.env.DOTENV_CONFIG_QUIET = "true";

process.env.ADMIN_SESSION_TOKEN_PEPPER =
    "9f86d081884c7d659a2feaa0c55ad015" +
    "a3bf4f1b2b0b822cd15d6c15b0f00a08";

process.env.REFRESH_TOKEN_PEPPER =
    "2c7e4a9f1b6d8035af27c9e4b1d08a63" +
    "5e2b7f9a1c4d8e306b5a7c9e2f1d4a60";

process.env.STREAM_REGISTRY_TTL_MS = "40";
process.env.STREAM_REGISTRY_SWEEP_MS = "10";

const transferRegistry =
    require(
        "../../../src/services/transfer-stream-registry.service"
    );

const uploadRegistry =
    require(
        "../../../src/services/upload-stream-registry.service"
    );

function esperar(ms) {

    return new Promise(
        resolver =>
            setTimeout(resolver, ms)
    );

}

after(() => {

    transferRegistry.registry.stop();
    uploadRegistry.registry.stop();

});

test(
    "transfer: registrar, consultar y eliminar",
    () => {

        const response = {};

        assert.equal(
            transferRegistry.registerTransfer(
                "t-1",
                response
            ),
            true
        );

        assert.equal(
            transferRegistry.registerTransfer(
                "t-1",
                {}
            ),
            false
        );

        assert.equal(
            transferRegistry.getTransferResponse(
                "t-1"
            ),
            response
        );

        assert.equal(
            transferRegistry.removeTransfer("t-1"),
            true
        );

        assert.equal(
            transferRegistry.getTransferResponse(
                "t-1"
            ),
            null
        );

    }
);

test(
    "transfer: una respuesta abandonada se destruye al expirar",
    async () => {

        const response = {
            destroyed: false,
            writableEnded: false,
            destroy() {

                this.destroyed = true;

            }
        };

        transferRegistry.registerTransfer(
            "t-expira",
            response
        );

        await esperar(80);

        assert.equal(
            transferRegistry.getTransferResponse(
                "t-expira"
            ),
            null
        );

        assert.equal(
            response.destroyed,
            true
        );

    }
);

test(
    "upload: conserva peticion y respuesta",
    () => {

        const request = {};
        const response = {};

        assert.equal(
            uploadRegistry.registerUpload(
                "u-1",
                request,
                response
            ),
            true
        );

        assert.equal(
            uploadRegistry.getUploadRequest(
                "u-1"
            ),
            request
        );

        assert.equal(
            uploadRegistry.getUploadResponse(
                "u-1"
            ),
            response
        );

        assert.equal(
            uploadRegistry.markUploadStarted(
                "u-1"
            ),
            true
        );

        assert.equal(
            uploadRegistry.markUploadStarted(
                "u-1"
            ),
            false
        );

        assert.equal(
            uploadRegistry.removeUpload("u-1"),
            true
        );

    }
);

test(
    "upload: expirar destruye las dos conexiones",
    async () => {

        const request = {
            destroyed: false,
            destroy() {

                this.destroyed = true;

            }
        };

        const response = {
            destroyed: false,
            writableEnded: false,
            destroy() {

                this.destroyed = true;

            }
        };

        uploadRegistry.registerUpload(
            "u-expira",
            request,
            response
        );

        await esperar(80);

        assert.equal(
            uploadRegistry.getUploadRequest(
                "u-expira"
            ),
            null
        );

        assert.equal(request.destroyed, true);
        assert.equal(response.destroyed, true);

    }
);
