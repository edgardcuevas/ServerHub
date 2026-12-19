const test =
    require("node:test");
const assert =
    require("node:assert/strict");

const {
    ejecutarConProgreso,
    formatearLimite
} =
    require(
        "../src/utils/exec.util"
    );

test(
    "el limite del timeout se muestra en segundos o minutos",
    () => {
        assert.equal(
            formatearLimite(250),
            "1 s"
        );
        assert.equal(
            formatearLimite(90000),
            "2 min"
        );
        assert.equal(
            formatearLimite(60 * 60 * 1000),
            "60 min"
        );
    }
);

test(
    "el timeout informa cuanto se espero antes de rendirse",
    async () => {
        await assert.rejects(
            ejecutarConProgreso({
                comando: process.execPath,
                args: [
                    "-e",
                    "setTimeout(() => {}, 30000)"
                ],
                timeoutMs: 250
            }),
            (error) => {
                assert.equal(
                    error.timedOut,
                    true
                );
                assert.match(
                    error.message,
                    /Tiempo de espera agotado tras 1 s ejecutando/
                );
                return true;
            }
        );
    }
);
