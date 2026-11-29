let modulo = null;

/**
 * systeminformation registra decenas de funciones y sondeos al
 * cargarse. Se carga en la primera consulta para que los
 * comandos que no lo necesitan (archivos, servicios, procesos
 * simples) no paguen ese coste de memoria.
 */
function si() {

    if (!modulo) {

        modulo =
            require("systeminformation");

    }

    return modulo;

}

module.exports = si;
