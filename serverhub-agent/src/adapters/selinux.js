/**
 * SELinux en modo Enforcing o Permissive sigue etiquetando los
 * ficheros. Sin `:Z` Docker monta el volumen con la etiqueta
 * equivocada y Caddy no puede leer su Caddyfile en Fedora.
 */
function interpretarSelinux(salidaGetenforce) {

    const texto =
        String(salidaGetenforce || "")
            .trim()
            .toLowerCase();

    if (texto === "enforcing") {
        return "enforcing";
    }

    if (texto === "permissive") {
        return "permissive";
    }

    return "disabled";

}

function necesitaEtiquetaSelinux(estado) {

    return (
        estado === "enforcing" ||
        estado === "permissive"
    );

}

/**
 * Solo se etiqueta la ruta del host. Si ya trae una opcion de
 * montaje o es una ruta de Windows, se deja intacta.
 */
function etiquetaVolumen(ruta, estado) {

    const texto = String(ruta || "");

    if (texto === "") {
        return texto;
    }

    if (!necesitaEtiquetaSelinux(estado)) {
        return texto;
    }

    if (texto.includes(":")) {
        return texto;
    }

    return `${texto}:Z`;

}

module.exports = {
    interpretarSelinux,
    necesitaEtiquetaSelinux,
    etiquetaVolumen
};
