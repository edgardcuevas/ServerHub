/** Receta fija de la preparacion, en el orden en que se ejecuta. */
const PREPARATION_STEPS = Object.freeze([
    "inspect",
    "packages",
    "docker",
    "docker-service",
    "edge-network",
    "caddy",
    "firewall",
    "deploy-user"
]);

const PREPARATION_MODES = Object.freeze([
    "INSPECT",
    "FULL"
]);

const VERSION_PATTERN =
    /^(\d+)\.(\d+)\.(\d+)/;

/**
 * Compara X.Y.Z ignorando sufijos como -beta. Devuelve null si
 * el texto no empieza por tres numeros, para no tomar un valor
 * desconocido por una version valida.
 */
function compareVersions(
    a,
    b
) {

    const partesA =
        VERSION_PATTERN.exec(String(a || ""));

    const partesB =
        VERSION_PATTERN.exec(String(b || ""));

    if (!partesA || !partesB) {
        return null;
    }

    for (let i = 1; i <= 3; i += 1) {

        const valorA = Number(partesA[i]);
        const valorB = Number(partesB[i]);

        if (valorA !== valorB) {
            return valorA > valorB ? 1 : -1;
        }

    }

    return 0;

}

function isVersionSupported(
    version,
    minimum
) {

    const comparacion =
        compareVersions(version, minimum);

    return (
        comparacion !== null &&
        comparacion >= 0
    );

}

module.exports = {
    PREPARATION_STEPS,
    PREPARATION_MODES,
    VERSION_PATTERN,
    compareVersions,
    isVersionSupported
};
