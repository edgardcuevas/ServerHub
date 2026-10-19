/**
 * Pruebas de integracion de dashboard.service.
 *
 * NATURALEZA DE ESTA PRUEBA
 *
 * Regresion contra un defecto real: el dashboard hacia AVG
 * sobre TODA la tabla server_metrics, sin ventana temporal. Como
 * las metricas se retienen 90 dias, con 100 agentes eran unos
 * 78 millones de filas agregadas por peticion, y el frontend
 * refresca cada 20 segundos y por usuario.
 *
 * Peor que el coste: el dato era ademas incorrecto para lo que
 * se muestra. El frontend lo pinta como "CPU promedio" con una
 * barra y umbrales de aviso en 60 y 85, o sea como un indicador
 * del estado actual. Un servidor que estuvo apagado 89 dias y
 * lleva una hora cargado aparecia casi a cero.
 *
 * Lo que fijan estas pruebas:
 *
 * 1. Las metricas fuera de la ventana no cuentan.
 * 2. La media sale solo de lo que hay dentro de la ventana.
 * 3. Sin datos devuelve 0 y no un null o un NaN que rompa el
 *    frontend.
 * 4. La consulta lleva filtro de tiempo. Esta ultima es
 *    estructural, a proposito: si alguien quita el filtro, la
 *    1 falla de forma_obvia, pero la 4 deja el motivo escrito.
 *
 * AISLAMIENTO
 *
 * Solo la base de pruebas. Cada prueba crea su usuario y sus
 * agentes, y la limpieza se limita a sus IDs.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("node:fs");

const path =
    require("node:path");

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    getDashboard
} = require(
    "../../src/services/dashboard.service"
);

const TEST_DATABASE_NAME =
    "serverhub_test";

const RUTA_SERVICIO =
    path.resolve(
        __dirname,
        "..",
        "..",
        "src",
        "services",
        "dashboard.service.js"
    );

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

/**
 * Media esperada dentro de la ventana.
 *
 * Se escribe a mano para no repetir el mismo calculo que hace
 * el codigo. Si ambos compartieran formula, un error en la
 * formula pasaria el test.
 */
function media(
    valores
) {

    return Number(
        (
            valores.reduce(
                (a, b) => a + b,
                0
            ) / valores.length
        ).toFixed(2)
    );

}

async function crearEscenario() {

    const user =
        await createTestUser();

    trackedUserIds.push(
        user.id
    );

    const server =
        await createTestServer({
            userId: user.id
        });

    trackedServerIds.push(
        server.id
    );

    const agent =
        await createTestAgent({
            serverId: server.id
        });

    trackedAgentIds.push(
        agent.id
    );

    return {
        userId: user.id,
        agentId: agent.id
    };

}

/**
 * Inserta metricas con fecha explicita.
 *
 * @param {number} agentId
 * @param {Array<{cpu:number, minutos:number}>} muestras
 *   Minutos hacia atras. 0 es ahora.
 */
async function insertarMetricas(
    agentId,
    muestras
) {

    const pool =
        getTestPool();

    for (
        const m of muestras
    ) {

        await pool.query(
            `
            INSERT INTO server_metrics
            (agent_id, cpu_usage, ram_usage,
             disk_usage, created_at)
            VALUES ($1, $2, $3, $4,
                    NOW() - ($5 || ' minutes')::interval)
            `,
            [
                agentId,
                m.cpu,
                m.cpu,
                m.cpu,
                String(m.minutos)
            ]
        );

    }

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

});

after(async () => {

    await cleanupTestData({
        userIds: [
            ...trackedUserIds
        ],
        serverIds: [
            ...trackedServerIds
        ],
        agentIds: [
            ...trackedAgentIds
        ]
    });

    await closeTestPool();

});

test(
    "las metricas fuera de la ventana no cuentan",
    async () => {

        const { userId, agentId } =
            await crearEscenario();

        /**
         * Reciente, dentro de la ventana.
         */
        await insertarMetricas(
            agentId,
            [
                { cpu: 40, minutos: 1 },
                { cpu: 40, minutos: 2 },
                { cpu: 40, minutos: 3 }
            ]
        );

        /**
         * Vieja, de hace dias. Antes de la correccion estas
         * dominaban el promedio: con una de cpu 10 y tres de
         * cpu 40, un promedio sin ventana daria 25.
         */
        await insertarMetricas(
            agentId,
            [
                { cpu: 10, minutos: 60 * 24 * 30 },
                { cpu: 10, minutos: 60 * 24 * 60 },
                { cpu: 10, minutos: 60 * 24 * 90 }
            ]
        );

        const d =
            await getDashboard(
                userId
            );

        assert.equal(
            d.avgCpu,
            40,
            "el promedio debe salir solo " +
            "de la ventana reciente, no de " +
            "las metricasviejas de 90 dias"
        );

        assert.equal(
            d.avgRam,
            40
        );

        assert.equal(
            d.avgDisk,
            40
        );

    }
);

test(
    "la media sale de lo que hay dentro de la ventana",
    async () => {

        const { userId, agentId } =
            await crearEscenario();

        await insertarMetricas(
            agentId,
            [
                { cpu: 10, minutos: 1 },
                { cpu: 20, minutos: 2 },
                { cpu: 30, minutos: 3 },
                { cpu: 40, minutos: 4 }
            ]
        );

        const d =
            await getDashboard(
                userId
            );

        assert.equal(
            d.avgCpu,
            media([10, 20, 30, 40])
        );

    }
);

test(
    "el borde de la ventana se respeta",
    async () => {

        const { userId, agentId } =
            await crearEscenario();

        /**
         * Justo dentro y justo fuera de una hora. Sirve para
         * fijar que el limite es el que se dice y no otro.
         */
        await insertarMetricas(
            agentId,
            [
                { cpu: 80, minutos: 5 }
            ]
        );

        await insertarMetricas(
            agentId,
            [
                { cpu: 5, minutos: 120 }
            ]
        );

        const d =
            await getDashboard(
                userId
            );

        assert.equal(
            d.avgCpu,
            80,
            "una muestra de hace dos " +
            "horas no debe entrar en un " +
            "promedio de la ultima hora"
        );

    }
);

test(
    "sin metricas devuelve 0 y no un NaN",
    async () => {

        const { userId } =
            await crearEscenario();

        const d =
            await getDashboard(
                userId
            );

        /**
         * El frontend hace Math.min(100, Math.max(0, valor)) y
         * lo pinta como porcentaje. Un null o un NaN darian
         * NaN en pantalla.
         */
        assert.equal(
            d.avgCpu,
            0
        );

        assert.equal(
            d.avgRam,
            0
        );

        assert.equal(
            d.avgDisk,
            0
        );

        assert.equal(
            typeof d.avgCpu,
            "number"
        );

        assert.ok(
            !Number.isNaN(
                d.avgCpu
            )
        );

    }
);

test(
    "un usuario sin servidores no rompe nada",
    async () => {

        const user =
            await createTestUser();

        trackedUserIds.push(
            user.id
        );

        const d =
            await getDashboard(
                user.id
            );

        assert.equal(
            d.totalServers,
            0
        );

        assert.equal(
            d.totalAgents,
            0
        );

        assert.equal(
            d.avgCpu,
            0
        );

    }
);

test(
    "la consulta lleva filtro de tiempo",
    async () => {

        /**
         * Prueba estructural. Las pruebas de arriba fallarian
         * sin el filtro, pero esta deja escrito POR QUE hace
         * falta, para que la proxima persona que toque esta
         * consulta sepa que no es decorativo.
         */
        const fuente =
            fs.readFileSync(
                RUTA_SERVICIO,
                "utf8"
            );

        assert.ok(
            fuente.includes(
                "created_at >"
            ),
            "la agregacion de metricas " +
            "debe filtrar por created_at"
        );

        /**
         * La ventana se aplica como parametro, no como literal
         * en el SQL. Se comprueba la conversion a interval y
         * que la ventana venga de una funcion, no escrita a
         * mano en la consulta.
         */
        assert.ok(
            fuente.includes(
                "::interval"
            ),
            "la ventana debe convertirse a " +
            "interval en la consulta"
        );

        assert.ok(
            fuente.includes(
                "ventanaHoras()"
            ),
            "la ventana debe venir de la " +
            "funcion ventanaHoras(), no " +
            "escrita dentro del SQL"
        );

        /**
     * Y una nota de por que la ventana es de una hora,
     * para que nadie la cambie sin pensar. Se busca la idea,
     * no una frase exacta: el comentario puede redactarse
     * distinto y seguir cumpliendo.
     */
        assert.ok(
            /una hora|1 hora|ultima hora/i.test(
                fuente
            ),
            "conviene documentar por que " +
            "la ventana es de una hora"
        );

    }
);

test(
    "la ventana se puede ajustar y aguanta valores raros",
    async () => {

        const { ventanaHoras } =
            require(
                "../../src/services/dashboard.service"
            );

        const original =
            process.env.DASHBOARD_WINDOW_HOURS;

        try {

            /**
             * El valor por defecto, sin configurar nada.
             */
            delete process.env
                .DASHBOARD_WINDOW_HOURS;

            assert.equal(
                ventanaHoras(),
                1
            );

            /**
             * Una ventana mayor se respeta.
             */
            process.env.DASHBOARD_WINDOW_HOURS =
                "24";

            assert.equal(
                ventanaHoras(),
                24
            );

            /**
             * Y los valores que no tienen sentido caen en el
             * valor por defecto. Es importante: si un
             * DASHBOARD_WINDOW_HOURS vacio devolviera NaN o
             * un numero negativo, la consulta podria acabar
             * mostrando el historico entero, que es justo lo
             * que esta correccion evita.
             */
            for (
                const raro of
                [
                    "",
                    "abc",
                    "-5",
                    "0"
                ]
            ) {

                process.env
                    .DASHBOARD_WINDOW_HOURS =
                    raro;

                assert.equal(
                    ventanaHoras(),
                    1,
                    `el valor "${raro}" debe ` +
                    "caer en la ventana por " +
                    "defecto"
                );

            }

        } finally {

            if (
                original === undefined
            ) {

                delete process.env
                    .DASHBOARD_WINDOW_HOURS;

            } else {

                process.env
                    .DASHBOARD_WINDOW_HOURS =
                    original;

            }

        }

    }
);