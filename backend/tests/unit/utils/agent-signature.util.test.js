const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const crypto =
    require("node:crypto");

const {
    payloadDeFirma,
    firmarPeticion,
    firmarCuerpoLegacy,
    firmaValida,
    nonceValido,
    timestampValido,
    dentroDeVentana,
    coincide
} = require(
    "../../../src/utils/agent-signature.util"
);

test(
    "la firma cubre metodo, ruta, timestamp y nonce",
    () => {

        const payload =
            payloadDeFirma({
                method: "post",
                path: "/api/agent/heartbeat",
                timestamp: 123,
                nonce: "a".repeat(32)
            });

        assert.equal(
            payload,
            "POST\n/api/agent/heartbeat\n123\n" +
            "a".repeat(32)
        );

    }
);

test(
    "firmarPeticion coincide con el HMAC del mismo payload",
    () => {

        const datos = {
            secret: "secreto",
            method: "POST",
            path: "/api/agent/stats",
            timestamp: 456,
            nonce: "b".repeat(32)
        };

        const esperado =
            crypto
                .createHmac(
                    "sha256",
                    datos.secret
                )
                .update(
                    payloadDeFirma(datos)
                )
                .digest("hex");

        assert.equal(
            firmarPeticion(datos),
            esperado
        );

    }
);

test(
    "cambiar la ruta o el metodo cambia la firma",
    () => {

        const base = {
            secret: "secreto",
            method: "POST",
            path: "/api/agent/heartbeat",
            timestamp: 789,
            nonce: "c".repeat(32)
        };

        assert.notEqual(
            firmarPeticion(base),
            firmarPeticion({
                ...base,
                path: "/api/agent/stats"
            })
        );

        assert.notEqual(
            firmarPeticion(base),
            firmarPeticion({
                ...base,
                method: "GET"
            })
        );

    }
);

test(
    "la comparacion rechaza firmas mal formadas o distintas",
    () => {

        const buena =
            firmarPeticion({
                secret: "secreto",
                method: "POST",
                path: "/api/agent/heartbeat",
                timestamp: Date.now(),
                nonce: "d".repeat(32)
            });

        assert.equal(
            firmaValida(buena),
            true
        );

        assert.equal(
            firmaValida("no-es-hex"),
            false
        );

        assert.equal(
            coincide(buena, buena),
            true
        );

        assert.equal(
            coincide(buena, "e".repeat(64)),
            false
        );

    }
);

test(
    "la ventana de reloj es de 30 segundos",
    () => {

        assert.equal(
            dentroDeVentana(Date.now()),
            true
        );

        assert.equal(
            dentroDeVentana(
                Date.now() - 31000
            ),
            false
        );

        assert.equal(
            dentroDeVentana(
                Date.now() + 31000
            ),
            false
        );

    }
);

test(
    "timestamp y nonce exigen el formato anterior",
    () => {

        assert.equal(
            timestampValido(Date.now()),
            true
        );

        assert.equal(
            timestampValido(String(Date.now())),
            false
        );

        assert.equal(
            nonceValido("a".repeat(32)),
            true
        );

        assert.equal(
            nonceValido("a".repeat(31)),
            false
        );

        assert.equal(
            firmarCuerpoLegacy({
                secret: "s",
                body: { a: 1 }
            }),
            crypto
                .createHmac("sha256", "s")
                .update(
                    JSON.stringify({ a: 1 })
                )
                .digest("hex")
        );

    }
);
