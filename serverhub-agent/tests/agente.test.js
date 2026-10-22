/**
 * El agente no debe volcar tokens ni secretos al log.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("node:fs");

const path =
    require("node:path");

const {
    enmascararToken
} = require("../src/agente");

const RUTA_AGENTE =
    path.join(
        __dirname,
        "..",
        "src",
        "agente.js"
    );

test(
    "el token se muestra enmascarado",
    () => {

        assert.equal(
            enmascararToken(
                "agt_1234567890abcd"
            ),
            "agt_****abcd"
        );

    }
);

test(
    "un token ilegible no se muestra parcialmente",
    () => {

        assert.equal(
            enmascararToken("corto"),
            "****"
        );

        assert.equal(
            enmascararToken(""),
            ""
        );

        assert.equal(
            enmascararToken(null),
            ""
        );

    }
);

test(
    "el arranque no interpola el token completo",
    () => {

        const fuente =
            fs.readFileSync(
                RUTA_AGENTE,
                "utf8"
            );

        assert.ok(
            !fuente.includes(
                "Token: ${credentials.agentToken}"
            ),
            "el token completo vuelve al log"
        );

    }
);

test(
    "el registro no imprime el objeto con el secreto",
    () => {

        const fuente =
            fs.readFileSync(
                RUTA_AGENTE,
                "utf8"
            );

        assert.ok(
            !/JSON\.stringify\(\s*resultado/.test(
                fuente
            ),
            "el resultado del registro incluye agentSecret"
        );

        assert.ok(
            fuente.includes(
                "resultado.agentId"
            ),
            "el log debe limitarse a un dato no secreto"
        );

    }
);
