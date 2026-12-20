/**
 * Valida :id y :commandId enteros antes de tocar la base.
 * Sin esto PostgreSQL responde 500 y filtra su motor; un id mal
 * formado es 400. Va con router.use(), asi que req.params esta
 * vacio y la URL se parsea a mano. No valida :transferId (UUID).
 */

// Parametros de ruta que deben ser enteros.
const PARAMETROS_ENTEROS = new Set([
    "id",
    "commandId",
    "applicationId",
    "databaseId",
    "backupId"
]);

const MENSAJE =
    "Identificador no válido";

/**
 * Solo digitos, sin cero inicial: ni signos ni decimales ni
 * digitos de otros alfabetos, que PostgreSQL rechazaria.
 */
const ENTERO_POSITIVO =
    /^[1-9][0-9]*$/;

// Maximo de un integer de PostgreSQL; se comprueba antes de
// que la base responda "value out of range" con un 500.
const MAX_INTEGER =
    2147483647;

// true si es un entero positivo representado como texto.
function esEnteroPositivo(
    valor
) {

    return (
        typeof valor === "string" &&
        ENTERO_POSITIVO.test(valor)
    );

}

/**
 * Devuelve los valores de :param del patron, o {} si la URL no
 * coincide entera. Ejemplo: "/31766/admin-session".
 */
function extraerParams(
    pathname,
    patron
) {

    const partes =
        pathname.split("/").filter(Boolean);

    const Patron =
        patron.split("/").filter(Boolean);

    // El patron debe cubrir la URL entera: si no, otra ruta con
    // distinto numero de segmentos casaria por error.
    if (
        partes.length !== Patron.length
    ) {

        return {};

    }

    const valores = {};

    for (
        let i = 0;
        i < Patron.length;
        i += 1
    ) {

        const nombre = Patron[i];

        if (
            !nombre.startsWith(":")
        ) {

            // Segmento fijo: tiene que coincidir exactamente.
            if (
                partes[i] !== nombre
            ) {

                return {};

            }

            continue;

        }

        const clave =
            nombre.slice(1);

        // ":id?" acepta el parametro entero o ausente.
        const opcional =
            clave.endsWith("?");

        const limpio =
            opcional
                ? clave.slice(0, -1)
                : clave;

        valores[limpio] =
            partes[i];

    }

    return valores;

}

/**
 * Comprueba todas las rutas de ROUTAS_A_VALIDAR; asi no hay que
 * mantener otra lista de parametros.
 *
 * @returns {import('express').RequestHandler}
 */
function validateIdParams() {

    return (req, res, next) => {

        for (
            const patron of ROUTAS_A_VALIDAR
        ) {

            const valores =
                extraerParams(
                    req.path,
                    patron
                );

            for (
                const nombre of
                PARAMETROS_ENTEROS
            ) {

                const valor =
                    valores[nombre];

                // Ausente: la ruta que lo exige respondera por su cuenta.
                if (
                    valor === undefined
                ) {

                    continue;

                }

                // Express podria haber parseado el valor: solo vale texto.
                if (
                    !esEnteroPositivo(valor) ||
                    Number(valor) >
                        MAX_INTEGER
                ) {

                    return res.status(400).json({
                        success: false,
                        message: MENSAJE
                    });

                }

            }

        }

        next();

    };

}

/**
 * Rutas con :id o :commandId numerico. Se compara con req.path,
 * ya sin el prefijo /api/server del router. :transferId es UUID.
 */
const ROUTAS_A_VALIDAR = [
    "/:databaseId",
    "/:databaseId/retry",
    "/:databaseId/actions/:action",
    "/:databaseId/backups",
    "/:databaseId/applications",
    "/:databaseId/backups/:backupId/download",
    "/:databaseId/backups/:backupId/restore",
    "/:databaseId/applications/:applicationId",
    "/:applicationId/deploy",
    "/:applicationId/zip-upload",
    "/:applicationId/actions/:action",
    "/:applicationId/deployments",
    "/:id",
    "/:id/metrics",
    "/:id/latest",
    "/:id/agent",
    "/:id/preparation",
    "/:id/preparation/steps/:step/retry",
    "/:id/verify-password",
    "/:id/admin-session",
    "/:id/admin-session/logout",
    "/:id/admin-session/refresh",
    "/:id/commands/:commandId",
    "/:id/commands/:commandId/events",
    "/:id/processes",
    "/:id/processes/details",
    "/:id/processes/kill",
    "/:id/processes/start",
    "/:id/processes/classify",
    "/:id/processes/tree",
    "/:id/services",
    "/:id/services/details",
    "/:id/services/start",
    "/:id/services/stop",
    "/:id/services/restart",
    "/:id/files/browse",
    "/:id/files/search",
    "/:id/files/download",
    "/:id/files/upload",
    "/:id/files/create-folder",
    "/:id/files/rename",
    "/:id/files/delete",
    "/:id/files/move",
    "/:id/system/reboot",
    "/:id/technologies/discovery",
    "/:id/download",
    "/:id/upload",
    "/download/:id",
    "/:id/events"
];

module.exports = {
    validateIdParams,
    esEnteroPositivo,
    extraerParams,
    PARAMETROS_ENTEROS,
    ROUTAS_A_VALIDAR,
    MENSAJE,
    ENTERO_POSITIVO
};
