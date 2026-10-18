/**
 * Valida los parametros de ruta que son enteros.
 *
 * Sin esto, un :id no numerico llega a una columna integer,
 * PostgreSQL rechaza el tipo y el controlador responde 500 con
 * su mensaje crudo, que filtra el motor de base de datos. Lo
 * dispara cualquier usuario autenticado escribiendo una letra
 * en un id.
 *
 * Va montado con router.use(), que corre ANTES de que Express
 * decida la ruta, cuando req.params todavia esta vacio. Por eso
 * el id se saca de la URL y no de req.params.
 *
 * NO valida :transferId, que es un UUID. Un id invalido es un
 * 400, no un 404: "abc" no es un servidor que no exista, es una
 * peticion mal formada.
 *
 * Detalle y razon de cada ruta: DOCUMENTACION.md.
 */

/**
 * Segmentos de la URL que deben ser enteros. Se compara el
 * nombre del parametro, no el valor.
 */
const PARAMETROS_ENTEROS = new Set([
    "id",
    "commandId"
]);

const MENSAJE =
    "Identificador no válido";

/**
 * Un id entero: solo digitos, sin cero inicial.
 *
 * Se rechazan los signos, los decimales, los espacios y las
 * letras porque ninguno identifica un registro, y varios llegan
 * hasta PostgreSQL para que sea el quien rechace el tipo.
 *
 * La expresion es ^...$ y no \d, porque \d en JavaScript
 * acepta tambien digitos de otros alfabetos (por ejemplo los
 * arabigos ٣), que PostgreSQL si rechazaria.
 */
const ENTERO_POSITIVO =
    /^[1-9][0-9]*$/;

/**
 * Maximo de un integer de PostgreSQL: 2147483647.
 *
 * Se comprueba aqui y no se deja que lo decida la base. Un
 * numero mayor llega a la consulta y provoke un 500 con
 * "value out of range" del mismo tipo que se queria evitar.
 */
const MAX_INTEGER =
    2147483647;

/**
 * @param {unknown} valor
 * @returns {boolean}
 */
function esEnteroPositivo(
    valor
) {

    return (
        typeof valor === "string" &&
        ENTERO_POSITIVO.test(valor)
    );

}

/**
 * Devuelve los valores de los parametros nombrados en un
 * patron de ruta, o un objeto vacio si la ruta NO es esa.
 *
 * @param {string} pathname Ruta sin query, por ejemplo
 *   "/31766/admin-session".
 * @param {string} patron Ruta de Express, por ejemplo
 *   "/:id/admin-session".
 * @returns {Record<string, string>} Vacio si no coincide.
 */
function extraerParams(
    pathname,
    patron
) {

    const partes =
        pathname.split("/").filter(Boolean);

    const Patron =
        patron.split("/").filter(Boolean);

    /**
     * El patron debe ocupar la URL entera. Si no, la ruta que
     * se esta mirando es otra.
     *
     * Esto importa: sin esta comprobacion, "/31766/admin-
     * session" casaria con el patron "/:id/download" y leeria
     * "admin-session" como si fuera el id, rechazando una
     * peticion perfectamente valida.
     */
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

            /**
             * Segmento fijo del patron (admin-session,
             * download...). Tiene que coincidir exactamente con
             * el de la URL, o no estamos ante esa ruta.
             */
            if (
                partes[i] !== nombre
            ) {

                return {};

            }

            continue;

        }

        const clave =
            nombre.slice(1);

        /**
         * Un parametro con sufijo, como ":id?", se acepta
         * entero o ausente.
         */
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
 * Middleware de validacion.
 *
 * No necesita recibe nombres: comprueba todas las rutas que
 * declara ROUTAS_A_VALIDAR. Asi no hay que mantener sincronizada
 * una lista de parametros con la de rutas.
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

                /**
                 * Ausente: la ruta que lo exige respondera
                 * por su cuenta. No es problema de este
                 * middleware.
                 */
                if (
                    valor === undefined
                ) {

                    continue;

                }

                /**
                 * Un valor ya decodificado puede no ser
                 * string si Express lo parseo, aunque en una
                 * ruta nunca ocurre. Se acepta solo texto.
                 */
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
 * Rutas cuyo :id o :commandId debe ser entero.
 *
 * Solo las que tienen id numerico. Se omiten a proposito las
 * de :transferId, que es un UUID.
 *
 * Se comparan con el path de la peticion DESPUES de quitar el
 * prefijo del Router: req.path dentro de un router montado en
 * /api/server es "/abc/commands/5", sin "/api/server".
 */
const ROUTAS_A_VALIDAR = [
    "/:id",
    "/:id/metrics",
    "/:id/latest",
    "/:id/agent",
    "/:id/verify-password",
    "/:id/admin-session",
    "/:id/admin-session/logout",
    "/:id/admin-session/refresh",
    "/:id/commands/:commandId",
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
    "/download/:id"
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
