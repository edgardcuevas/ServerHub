/**
 * Describe un comando sin ejecutarlo.
 *
 * Los adaptadores devuelven estas fichas y el servicio de
 * preparacion las ejecuta. Asi los argumentos se pueden probar sin
 * tocar el servidor, y ningun dato del panel acaba dentro de una
 * linea de shell.
 */
function crearComando({
    id,
    descripcion,
    comando,
    args = [],
    env = {},
    timeoutMs,
    silencioso = false
}) {

    return {
        id: id || `${comando} ${args.join(" ")}`,
        descripcion:
            descripcion ||
            `${comando} ${args.join(" ")}`,
        comando,
        args,
        env,
        timeoutMs,
        silencioso
    };

}

function formatearComando(paso) {

    return [
        paso.comando,
        ...paso.args
    ].join(" ");

}

module.exports = {
    crearComando,
    formatearComando
};
